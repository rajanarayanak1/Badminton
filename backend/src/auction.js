const express = require('express');
const { query, tx } = require('./db');
const { HttpError, wrap, loadTournament, posInt } = require('./util');

const BASE_BID = 500;
const STEP_LOW = 500;
const STEP_HIGH = 1000;
const STEP_THRESHOLD = 5000; // once the bid reaches this, step-up becomes 1000
const CAPTAIN = 'captain';   // category name (case-insensitive) that counts as the captain category

const stepFor = (bid) => (bid >= STEP_THRESHOLD ? STEP_HIGH : STEP_LOW);
const nextBid = (cur) => (cur == null ? BASE_BID : cur + stepFor(cur));

/* ---------- helpers (all take a query-capable `c`) ---------- */
async function teamsInfo(c, tid) {
  return (await c.query(
    `SELECT m.*,
       (SELECT COUNT(*)::int FROM players p WHERE p.team_id=m.id) AS player_count,
       (SELECT p.name FROM players p JOIN categories k ON k.id=p.category_id
         WHERE p.team_id=m.id AND lower(k.name)='${CAPTAIN}' LIMIT 1) AS captain_name
     FROM teams m WHERE m.tournament_id=$1 ORDER BY m.id`, [tid])).rows
    .map((t) => ({ ...t, has_captain: !!t.captain_name }));
}
const pendingCaptains = async (c, tid) => (await c.query(
  `SELECT COUNT(*)::int n FROM players p JOIN categories k ON k.id=p.category_id
   WHERE p.tournament_id=$1 AND p.auction_status='pending' AND lower(k.name)='${CAPTAIN}'`, [tid])).rows[0].n;
const isCaptain = async (c, playerId) => !!playerId && (await c.query(
  `SELECT 1 FROM players p JOIN categories k ON k.id=p.category_id WHERE p.id=$1 AND lower(k.name)='${CAPTAIN}'`, [playerId])).rowCount;

const setCurrent = async (c, tid, pid) => {
  await c.query('UPDATE auctions SET current_player_id=$1, current_bid=NULL, current_team_id=NULL WHERE tournament_id=$2', [pid, tid]);
  if (pid) await c.query('DELETE FROM bid_optouts WHERE player_id=$1', [pid]); // a fresh player starts with nobody opted out
};

// A team must still be able to fill its whole squad: after this player it needs BASE_BID for each of the other empty slots.
// So the highest it may bid = purse - (empty slots - 1) * BASE_BID, and never more than the purse (it cannot go below 0).
const teamFlags = (t, nb, restrictCaptain, opted, currentTeamId, hasPlayer) => {
  const required = Math.max(0, t.max_players - t.player_count);
  const max_bid = required >= 1 ? Math.max(0, t.purse_remaining - (required - 1) * BASE_BID) : 0;
  // a team that is full / cannot afford the next bid / may not take another captain counts as opted out automatically
  const eligible = !!hasPlayer && required >= 1 && max_bid >= nb && !(restrictCaptain && t.has_captain);
  const opted_out = opted.has(t.id);
  return {
    required, max_bid, eligible, opted_out,
    can_bid: eligible && !opted_out && t.id !== currentTeamId,
    // opting out is only possible before the first bid; while a captain is still needed, teams without one must bid or lose out
    can_optout: eligible && !opted_out && !currentTeamId && !(restrictCaptain && !t.has_captain),
  };
};
const optedSet = async (c, pid) => new Set(pid ? (await c.query('SELECT team_id FROM bid_optouts WHERE player_id=$1', [pid])).rows.map((x) => x.team_id) : []);

// If nobody can (or wants to) bid for the player on the block, the player goes unsold automatically.
async function settle(c, tid, notices) {
  for (let i = 0; i < 500; i++) {
    const a = (await c.query('SELECT * FROM auctions WHERE tournament_id=$1', [tid])).rows[0];
    if (a.status !== 'active' || !a.current_player_id || a.current_team_id) return;
    const teams = await teamsInfo(c, tid);
    const restrict = (await isCaptain(c, a.current_player_id)) && teams.some((x) => !x.has_captain);
    if (restrict) return; // captains cannot go unsold while a team still needs one
    const opted = await optedSet(c, a.current_player_id);
    const nb = nextBid(a.current_bid);
    if (teams.some((t) => teamFlags(t, nb, restrict, opted, null, true).can_bid)) return;
    await doUnsold(c, tid, notices, true);
  }
}
const advance = async (c, tid, notices) => { await pickNext(c, tid, notices); await settle(c, tid, notices); };

async function doUnsold(c, tid, notices, auto) {
  const a = (await c.query('SELECT current_player_id FROM auctions WHERE tournament_id=$1', [tid])).rows[0];
  const p = (await c.query('SELECT * FROM players WHERE id=$1', [a.current_player_id])).rows[0];
  const lead = auto ? 'Every team opted out or cannot bid — ' : '';
  if (p.unsold_count >= 1) {
    await c.query("UPDATE players SET auction_status='out', unsold_count=unsold_count+1 WHERE id=$1", [p.id]);
    notices.push(`${lead}${p.name} went unsold twice and is out of the tournament.`);
  } else {
    await c.query("UPDATE players SET auction_status='unsold', unsold_count=1 WHERE id=$1", [p.id]);
    notices.push(`${lead}${p.name} is unsold and will return for a second round.`);
  }
  await clearCurrent(c, tid);
  await pickNext(c, tid, notices);
}

/* ---------- live updates (server-sent events): clients are told "something changed" and re-read their own view ---------- */
const listeners = new Map(); // tournament id -> Set(res)
function subscribe(tid, req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  if (req.socket) { req.socket.setNoDelay(true); req.socket.setKeepAlive(true, 15000); }
  res.write('retry: 2000\n\n');
  if (!listeners.has(tid)) listeners.set(tid, new Set());
  listeners.get(tid).add(res);
  const hb = setInterval(() => res.write(': hb\n\n'), 10000);
  req.on('close', () => { clearInterval(hb); const set = listeners.get(tid); if (set) { set.delete(res); if (!set.size) listeners.delete(tid); } });
}
const publish = (tid) => { for (const res of listeners.get(tid) || []) res.write(`data: ${Date.now()}\n\n`); };
const clearCurrent = (c, tid) => setCurrent(c, tid, null);

// Picks the next player automatically and puts them on the block.
//  1) while any team lacks a captain -> random pending captain
//  2) otherwise -> random pending player from any category
//  3) when the pool is empty, unsold players come back once (second round)
//  4) nothing left (or every squad full) -> auction completes
async function pickNext(c, tid, notices) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const teams = await teamsInfo(c, tid);
    if (!teams.some((t) => t.player_count < t.max_players)) {
      await c.query("UPDATE auctions SET status='completed' WHERE tournament_id=$1", [tid]);
      notices.push('All squads are full — auction completed.');
      return null;
    }
    let pick = null;
    if (teams.some((t) => !t.has_captain))
      pick = (await c.query(
        `SELECT p.id FROM players p JOIN categories k ON k.id=p.category_id
         WHERE p.tournament_id=$1 AND p.auction_status='pending' AND lower(k.name)='${CAPTAIN}' ORDER BY random() LIMIT 1`, [tid])).rows[0];
    if (!pick)
      pick = (await c.query(
        "SELECT id FROM players WHERE tournament_id=$1 AND auction_status='pending' ORDER BY random() LIMIT 1", [tid])).rows[0];
    if (pick) { await setCurrent(c, tid, pick.id); return pick.id; }
    const rq = await c.query("UPDATE players SET auction_status='pending' WHERE tournament_id=$1 AND auction_status='unsold'", [tid]);
    if (!rq.rowCount) break;
    notices.push(`${rq.rowCount} unsold player(s) are back for a second round.`);
  }
  await c.query("UPDATE auctions SET status='completed' WHERE tournament_id=$1", [tid]);
  notices.push('All players have been auctioned — auction completed.');
  return null;
}

/* ---------- state ---------- */
async function getState(tid, q = query) {
  const a = (await q('SELECT * FROM auctions WHERE tournament_id=$1', [tid])).rows[0];
  const teams = await teamsInfo({ query: q }, tid);
  const counts = (await q('SELECT auction_status s, COUNT(*)::int n FROM players WHERE tournament_id=$1 GROUP BY 1', [tid])).rows;
  const c = Object.fromEntries(counts.map((x) => [x.s, x.n]));
  let player = null;
  if (a.current_player_id)
    player = (await q(
      `SELECT p.id, p.name, p.email, p.gender, p.unsold_count, k.name AS category_name FROM players p JOIN categories k ON k.id=p.category_id WHERE p.id=$1`,
      [a.current_player_id])).rows[0];
  const bids = a.current_player_id
    ? (await q(
        `SELECT b.amount, m.name AS team_name FROM bids b JOIN teams m ON m.id=b.team_id
         WHERE b.player_id=$1 ORDER BY b.id DESC LIMIT 8`, [a.current_player_id])).rows
    : [];
  const recent = (await q(
    `SELECT p.id, p.name, p.auction_status, p.sold_price, p.unsold_count, m.name AS team_name, k.name AS category_name
     FROM players p JOIN categories k ON k.id=p.category_id LEFT JOIN teams m ON m.id=p.team_id
     WHERE p.tournament_id=$1 AND p.auction_status IN ('sold','unsold','out') ORDER BY p.id DESC LIMIT 15`, [tid])).rows;
  const roundRow = (await q(
    "SELECT COALESCE(MAX(unsold_count),0)+1 AS r FROM players WHERE tournament_id=$1 AND auction_status='pending'", [tid])).rows[0];

  const teamsWithout = teams.filter((t) => !t.has_captain).length;
  const capPending = await pendingCaptains({ query: q }, tid);
  const captainPhase = a.status === 'active' && teamsWithout > 0 && capPending > 0;
  const onBlockCaptain = player ? await isCaptain({ query: q }, player.id) : false;
  const restrictCaptain = onBlockCaptain && teamsWithout > 0; // 1 captain per team applies during the captain phase
  const nb = nextBid(a.current_bid);
  const opted = await optedSet({ query: q }, a.current_player_id);
  return {
    status: a.status, player, current_bid: a.current_bid, current_team_id: a.current_team_id,
    next_bid: nb, step: a.current_bid == null ? null : stepFor(a.current_bid),
    phase: captainPhase ? 'captains' : 'players',
    round: player ? player.unsold_count + 1 : roundRow.r,
    captains: { pending: capPending, teams_without: teamsWithout },
    can_unsold: !!player && !restrictCaptain && !a.current_team_id, // once a team has bid the player can only be sold
    teams: teams.map((t) => ({ ...t, ...teamFlags(t, nb, restrictCaptain, opted, a.current_team_id, !!player) })),
    pending: c.pending || 0, sold: c.sold || 0, unsold: c.unsold || 0, out: c.out || 0, bids, recent,
    config: { base: BASE_BID, step_low: STEP_LOW, step_high: STEP_HIGH, threshold: STEP_THRESHOLD },
  };
}

const r = express.Router({ mergeParams: true });
// fn may return a notice string / array of strings that is sent back with the new state
const respond = (fn) => wrap(async (req, res) => {
  const t = await loadTournament(req);
  const notices = [];
  const events = []; // structured "player sold" events, used by the UI for the sold animation
  const extra = await fn(req, t, notices, events);
  if (typeof extra === 'string') notices.push(extra);
  if (req.method !== 'GET') publish(t.id);
  res.json({ ...(await getState(t.id)), notice: notices.join(' '), events });
});
const lockAuction = async (c, tid) => (await c.query('SELECT * FROM auctions WHERE tournament_id=$1 FOR UPDATE', [tid])).rows[0];

r.get('/', respond(async () => {}));

r.post('/start', respond(async (req, t, notices) => {
  await tx(async (c) => {
    const a = await lockAuction(c, t.id);
    if (a.status === 'active') throw new HttpError(409, 'Auction is already running');
    const teams = (await c.query('SELECT COUNT(*)::int n FROM teams WHERE tournament_id=$1', [t.id])).rows[0].n;
    if (teams < 2) throw new HttpError(409, 'Create at least 2 teams before starting the auction');
    const pending = (await c.query("SELECT COUNT(*)::int n FROM players WHERE tournament_id=$1 AND auction_status='pending'", [t.id])).rows[0].n;
    if (!pending) throw new HttpError(409, 'No players available for auction');
    await c.query("UPDATE auctions SET status='active' WHERE tournament_id=$1", [t.id]);
    if (!a.current_player_id) await advance(c, t.id, notices);
  });
}));

// Normally automatic. Manual trigger only matters if the block is empty (e.g. after resuming).
r.post('/next', respond(async (req, t, notices) => {
  await tx(async (c) => {
    const a = await lockAuction(c, t.id);
    if (a.status !== 'active') throw new HttpError(409, 'Auction is not active');
    if (a.current_player_id) throw new HttpError(409, 'A player is already on the block');
    await advance(c, t.id, notices);
  });
}));

async function bidTx(tid, teamId) {
  await tx(async (c) => {
    const a = await lockAuction(c, tid);
    if (a.status !== 'active' || !a.current_player_id) throw new HttpError(409, 'No player is on the block');
    const team = (await c.query('SELECT * FROM teams WHERE id=$1 AND tournament_id=$2 FOR UPDATE', [teamId, tid])).rows[0];
    if (!team) throw new HttpError(400, 'Invalid team');
    if (a.current_team_id === team.id) throw new HttpError(409, `${team.name} already holds the highest bid`);
    if ((await optedSet(c, a.current_player_id)).has(team.id)) throw new HttpError(409, `${team.name} has opted out of this player`);
    const teams = await teamsInfo(c, tid);
    const me = teams.find((x) => x.id === team.id);
    if (me.player_count >= team.max_players) throw new HttpError(409, `${team.name} has a full squad`);
    if ((await isCaptain(c, a.current_player_id)) && teams.some((x) => !x.has_captain) && me.has_captain)
      throw new HttpError(409, `${team.name} already has a captain (${me.captain_name}) — only 1 captain per team`);
    const amount = nextBid(a.current_bid);
    if (amount > team.purse_remaining) throw new HttpError(409, `${team.name} cannot afford ${amount}`);
    const others = me.max_players - me.player_count - 1;
    const maxBid = team.purse_remaining - others * BASE_BID;
    if (amount > maxBid) throw new HttpError(409, `${team.name} must keep ${BASE_BID} for each of its ${others} other empty squad spot${others === 1 ? '' : 's'} — its highest allowed bid is ${Math.max(0, maxBid)}`);
    await c.query('UPDATE auctions SET current_bid=$1, current_team_id=$2 WHERE tournament_id=$3', [amount, team.id, tid]);
    await c.query('INSERT INTO bids (tournament_id, player_id, team_id, amount) VALUES ($1,$2,$3,$4)', [tid, a.current_player_id, team.id, amount]);
  });
  publish(tid);
}
// A team gives up on the player on the block. Only possible before the first bid; when every team has opted out (or cannot bid) the player goes unsold.
async function optOutTx(tid, teamId) {
  const notices = [];
  await tx(async (c) => {
    const a = await lockAuction(c, tid);
    if (a.status !== 'active' || !a.current_player_id) throw new HttpError(409, 'No player is on the block');
    if (a.current_team_id) throw new HttpError(409, 'A bid has already been placed — opting out is closed for this player');
    const team = (await c.query('SELECT * FROM teams WHERE id=$1 AND tournament_id=$2 FOR UPDATE', [teamId, tid])).rows[0];
    if (!team) throw new HttpError(400, 'Invalid team');
    const teams = await teamsInfo(c, tid);
    const restrict = (await isCaptain(c, a.current_player_id)) && teams.some((x) => !x.has_captain);
    const f = teamFlags(teams.find((x) => x.id === team.id), nextBid(a.current_bid), restrict, await optedSet(c, a.current_player_id), null, true);
    if (f.opted_out) return;
    if (!f.can_optout) throw new HttpError(409, restrict && !teams.find((x) => x.id === team.id).has_captain
      ? 'Your team still needs a captain, so you cannot opt out of a captain' : 'Your team cannot bid for this player, so it is already out');
    await c.query('INSERT INTO bid_optouts (player_id, team_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [a.current_player_id, team.id]);
    await settle(c, tid, notices);
  });
  publish(tid);
  return notices;
}
r.post('/bid', respond(async (req, t) => { await bidTx(t.id, posInt(req.body.team_id)); }));

r.post('/sell', respond(async (req, t, notices, events) => {
  await tx(async (c) => {
    const a = await lockAuction(c, t.id);
    if (!a.current_player_id) throw new HttpError(409, 'No player is on the block');
    if (!a.current_team_id) throw new HttpError(409, 'No bids yet — mark the player unsold instead');
    const wasCaptain = await isCaptain(c, a.current_player_id);
    const sold = (await c.query(
      `SELECT p.name, k.name AS category, m.name AS team FROM players p JOIN categories k ON k.id=p.category_id, teams m
       WHERE p.id=$1 AND m.id=$2`, [a.current_player_id, a.current_team_id])).rows[0];
    events.push({ player: sold.name, category: sold.category, team_id: a.current_team_id, team: sold.team, price: a.current_bid, auto: false });
    const upd = await c.query(
      'UPDATE teams SET purse_remaining = purse_remaining - $1 WHERE id=$2 AND purse_remaining >= $1', [a.current_bid, a.current_team_id]);
    if (!upd.rowCount) throw new HttpError(409, 'Team no longer has enough purse');
    await c.query("UPDATE players SET auction_status='sold', team_id=$1, sold_price=$2 WHERE id=$3", [a.current_team_id, a.current_bid, a.current_player_id]);
    await clearCurrent(c, t.id);

    // Last captain rule: one team still needs a captain and exactly one captain is left -> auto-sell at the highest captain price.
    if (wasCaptain) {
      const teams = await teamsInfo(c, t.id);
      const need = teams.filter((x) => !x.has_captain);
      if (need.length === 1 && (await pendingCaptains(c, t.id)) === 1) {
        const last = (await c.query(
          `SELECT p.id, p.name FROM players p JOIN categories k ON k.id=p.category_id
           WHERE p.tournament_id=$1 AND p.auction_status='pending' AND lower(k.name)='${CAPTAIN}'`, [t.id])).rows[0];
        const top = (await c.query(
          `SELECT COALESCE(MAX(p.sold_price),$2)::int AS v FROM players p JOIN categories k ON k.id=p.category_id
           WHERE p.tournament_id=$1 AND p.auction_status='sold' AND lower(k.name)='${CAPTAIN}'`, [t.id, BASE_BID])).rows[0].v;
        const team = (await c.query('SELECT * FROM teams WHERE id=$1 FOR UPDATE', [need[0].id])).rows[0];
        const price = Math.min(top, team.purse_remaining);
        await c.query('UPDATE teams SET purse_remaining = purse_remaining - $1 WHERE id=$2', [price, team.id]);
        await c.query("UPDATE players SET auction_status='sold', team_id=$1, sold_price=$2 WHERE id=$3", [team.id, price, last.id]);
        events.push({ player: last.name, category: 'Captain', team_id: team.id, team: team.name, price, auto: true });
        notices.push(`Last captain ${last.name} went to ${team.name} for ${price}` +
          (price < top ? ` (capped at their remaining purse; highest captain price was ${top}).` : ' — the highest captain price.'));
      }
    }
    await advance(c, t.id, notices);
  });
}));

r.post('/unsold', respond(async (req, t, notices) => {
  await tx(async (c) => {
    const a = await lockAuction(c, t.id);
    if (!a.current_player_id) throw new HttpError(409, 'No player is on the block');
    if (a.current_team_id) throw new HttpError(409, 'A team has already bid for this player, so they cannot be marked unsold — sell them to the leading team');
    const teams = await teamsInfo(c, t.id);
    if ((await isCaptain(c, a.current_player_id)) && teams.some((x) => !x.has_captain))
      throw new HttpError(409, 'Captains cannot go unsold while a team still needs a captain');
    await doUnsold(c, t.id, notices, false);
    await settle(c, t.id, notices);
  });
}));

r.get('/stream', (req, res) => { loadTournament(req).then((t) => subscribe(t.id, req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message })); });

r.post('/end', respond(async (req, t) => {
  const a = (await query('SELECT current_player_id FROM auctions WHERE tournament_id=$1', [t.id])).rows[0];
  if (a.current_player_id) throw new HttpError(409, 'Finish the current player first');
  await query("UPDATE auctions SET status='completed' WHERE tournament_id=$1", [t.id]);
}));

r.post('/resume', respond(async (req, t, notices) => {
  await tx(async (c) => {
    const a = await lockAuction(c, t.id);
    if (a.status !== 'completed') return;
    await c.query("UPDATE auctions SET status='active' WHERE tournament_id=$1", [t.id]);
    if (!a.current_player_id) await advance(c, t.id, notices);
  });
}));

// what a team owner may see: no logins / emails of other teams or players
r.teamState = async (tid, teamId) => {
  const st = await getState(tid);
  const pick = (t) => ({ id: t.id, name: t.name, max_players: t.max_players, purse_remaining: t.purse_remaining, purse_total: t.purse_total, player_count: t.player_count,
    captain_name: t.captain_name, has_captain: t.has_captain, required: t.required, max_bid: t.max_bid, opted_out: t.opted_out,
    eligible: t.eligible, can_bid: t.can_bid, can_optout: t.can_optout });
  const { teams, player, ...rest } = st;
  return { ...rest, player: player && { id: player.id, name: player.name, gender: player.gender, category_name: player.category_name, unsold_count: player.unsold_count },
    teams: teams.map(pick), me: pick(teams.find((t) => t.id === teamId)), can_unsold: undefined };
};
r.bidTx = bidTx; r.optOutTx = optOutTx; r.subscribe = subscribe;
module.exports = r;
