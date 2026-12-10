const express = require('express');
const { query, tx } = require('./db');
const { requireManager, requireScoring } = require('./auth');
const { HttpError, wrap, loadTournament } = require('./util');
const { schedule } = require('./scheduler');
const { replay } = require('./scoring');

const r = express.Router();
const MIN = 60 * 1000;

// ---------- helpers ----------
const curSeason = async (tid, c = { query }) => (await c.query('SELECT current_season FROM tournaments WHERE id=$1', [tid])).rows[0].current_season;
// The fixture of one season (default: the current season). A new season has no fixture until one is generated.
async function getFixture(tid, c = { query }, season) {
  const s = season || await curSeason(tid, c);
  return (await c.query('SELECT * FROM fixtures WHERE tournament_id=$1 AND season=$2', [tid, s])).rows[0] || null;
}

// Every (team A entry k) vs (team B entry k) pairing, per game format, built from the line-ups the teams chose.
async function buildMatches(c, tid, teamIds) {
  const formats = (await c.query('SELECT * FROM game_formats WHERE tournament_id=$1 ORDER BY id', [tid])).rows;
  const rows = (await c.query(
    `SELECT team_id, format_id, entry_no, player_id FROM lineup_entries WHERE team_id = ANY($1) ORDER BY entry_no, id`, [teamIds])).rows;
  const entry = (team, fmt, k) => rows.filter((x) => x.team_id === team && x.format_id === fmt && x.entry_no === k).map((x) => x.player_id);
  const out = [];
  for (let i = 0; i < teamIds.length; i++)
    for (let j = i + 1; j < teamIds.length; j++)
      for (const f of formats)
        for (let k = 1; k <= f.entries; k++) {
          const pa = entry(teamIds[i], f.id, k), pb = entry(teamIds[j], f.id, k);
          if (pa.length === f.team_size && pb.length === f.team_size)
            out.push({ team_a: teamIds[i], team_b: teamIds[j], format_id: f.id, entry_no: k, pa, pb, players: [...pa, ...pb] });
        }
  return out;
}

async function insertMatches(c, tid, stage, list, courts, baseStart, minutes, slotOffset, opts = {}) {
  const placed = schedule(list.map((m, i) => ({ key: i, players: m.players })), courts, opts);
  for (const p of placed.out) {
    const m = list[p.key];
    const startAt = new Date(baseStart.getTime() + p.slot * minutes * MIN);
    const id = (await c.query(
      `INSERT INTO matches (tournament_id, stage, format_id, entry_no, team_a_id, team_b_id, slot, court, start_at, season)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [tid, stage, m.format_id, m.entry_no, m.team_a, m.team_b, slotOffset + p.slot, p.court, startAt, opts.season])).rows[0].id;
    for (const pid of m.pa) await c.query('INSERT INTO match_players (match_id, team_id, player_id) VALUES ($1,$2,$3)', [id, m.team_a, pid]);
    for (const pid of m.pb) await c.query('INSERT INTO match_players (match_id, team_id, player_id) VALUES ($1,$2,$3)', [id, m.team_b, pid]);
  }
  return placed;
}

// All matches of a tournament with names and the live score computed from the recorded points.
async function loadMatches(tid, minutes, season) {
  const ms = (await query(
    `SELECT m.*, f.name AS format_name, f.team_size, ta.name AS team_a_name, tb.name AS team_b_name
     FROM matches m JOIN game_formats f ON f.id=m.format_id JOIN teams ta ON ta.id=m.team_a_id JOIN teams tb ON tb.id=m.team_b_id
     WHERE m.tournament_id=$1 AND m.season=$2 ORDER BY (m.stage='final'), m.slot, m.court`, [tid, season])).rows;
  if (!ms.length) return [];
  const ids = ms.map((m) => m.id);
  const pl = (await query(
    `SELECT mp.match_id, mp.team_id, p.id, p.name FROM match_players mp JOIN players p ON p.id=mp.player_id WHERE mp.match_id = ANY($1) ORDER BY p.name`, [ids])).rows;
  const pts = (await query('SELECT match_id, side FROM match_points WHERE match_id = ANY($1) ORDER BY match_id, seq', [ids])).rows;
  const sides = new Map();
  for (const p of pts) { if (!sides.has(p.match_id)) sides.set(p.match_id, []); sides.get(p.match_id).push(p.side); }
  return ms.map((m) => {
    const s = replay(sides.get(m.id) || [], m.sets, m);
    return {
      id: m.id, stage: m.stage, format_id: m.format_id, format: m.format_name, entry_no: m.entry_no, slot: m.slot, court: m.court,
      start_at: m.start_at, end_at: new Date(new Date(m.start_at).getTime() + minutes * MIN), status: m.status, sets: m.sets, points_to: m.points_to, cap_at: m.cap_at, interval_at: m.interval_at,
      winner_team_id: m.winner_team_id, margin: m.margin,
      team_a: { id: m.team_a_id, name: m.team_a_name, players: pl.filter((x) => x.match_id === m.id && x.team_id === m.team_a_id).map((x) => x.name) },
      team_b: { id: m.team_b_id, name: m.team_b_name, players: pl.filter((x) => x.match_id === m.id && x.team_id === m.team_b_id).map((x) => x.name) },
      score: { games: s.games, current: s.current, game_no: s.game_no, games_a: s.games_a, games_b: s.games_b, winner: s.winner,
        points_a: s.points_a, points_b: s.points_b, interval: s.interval, hint: s.hint, game_just_won: s.game_just_won, points_played: s.points_played },
    };
  });
}

// Team table: 1 point per match won; ties broken by the total winning margin, then overall points difference.
function standings(teams, matches) {
  const rows = new Map(teams.map((t) => [t.id, { team_id: t.id, team: t.name, played: 0, won: 0, lost: 0, points: 0, margin: 0, pf: 0, pa: 0 }]));
  for (const m of matches.filter((x) => x.stage === 'league' && x.status === 'completed')) {
    const a = rows.get(m.team_a.id), b = rows.get(m.team_b.id);
    if (!a || !b) continue;
    a.played++; b.played++;
    a.pf += m.score.points_a; a.pa += m.score.points_b; b.pf += m.score.points_b; b.pa += m.score.points_a;
    const w = m.winner_team_id === a.team_id ? a : b, l = w === a ? b : a;
    w.won++; w.points++; w.margin += m.margin; l.lost++;
  }
  const list = [...rows.values()].map((x) => ({ ...x, diff: x.pf - x.pa }));
  list.sort((x, y) => y.points - x.points || y.margin - x.margin || y.diff - x.diff || x.team.localeCompare(y.team));
  return list.map((x, i) => ({ ...x, rank: i + 1 }));
}

function finalResult(matches, fixture, teams) {
  const fm = matches.filter((m) => m.stage === 'final');
  if (!fm.length) return null;
  const ids = [...new Set(fm.flatMap((m) => [m.team_a.id, m.team_b.id]))];
  const name = (id) => (teams.find((t) => t.id === id) || {}).name;
  const stat = Object.fromEntries(ids.map((id) => [id, { team_id: id, team: name(id), won: 0, margin: 0 }]));
  for (const m of fm.filter((x) => x.status === 'completed')) { stat[m.winner_team_id].won++; stat[m.winner_team_id].margin += m.margin; }
  const done = fm.every((m) => m.status === 'completed');
  const [x, y] = ids.map((id) => stat[id]);
  let champion = null, tie = false;
  if (done) {
    if (x.won !== y.won) champion = x.won > y.won ? x : y;
    else if (x.margin !== y.margin) champion = x.margin > y.margin ? x : y;
    else if (fixture.champion_team_id && stat[fixture.champion_team_id]) champion = stat[fixture.champion_team_id];
    else tie = true;
  }
  const runner = champion ? (champion === x ? y : x) : null;
  return { total: fm.length, completed: fm.filter((m) => m.status === 'completed').length, done, teams: [x, y], tie,
    champion: champion && { team_id: champion.team_id, team: champion.team }, runner_up: runner && { team_id: runner.team_id, team: runner.team } };
}

// Court usage of the league fixture: time slots in which no court is used, from the stored schedule.
async function leagueStats(tid, season) {
  const used = new Set((await query("SELECT DISTINCT slot FROM matches WHERE tournament_id=$1 AND stage='league' AND season=$2", [tid, season])).rows.map((x) => x.slot));
  const last = used.size ? Math.max(...used) : -1;
  let empty = 0; for (let s = 0; s <= last; s++) if (!used.has(s)) empty++;
  return { empty_slots: empty };
}

// Provisional final schedule: the finalists are only known when the league ends, but the slots can be planned now.
// One placeholder per (game format, entry) that is played in the league, laid out court by court from the final start time.
function finalPlan(fx, matches) {
  const league = matches.filter((m) => m.stage === 'league');
  if (!league.length) return { default_start_at: null, plan: null };
  const offset = Math.max(...league.map((m) => m.slot)) + 1;
  const def = new Date(new Date(fx.start_at).getTime() + offset * fx.match_minutes * MIN);
  const base = fx.final_start_at ? new Date(fx.final_start_at) : def;
  if (matches.some((m) => m.stage === 'final')) return { default_start_at: def, plan: null };
  const seen = new Map();
  for (const m of league) seen.set(m.format_id + ':' + m.entry_no, { format: m.format, entry_no: m.entry_no, format_id: m.format_id });
  const list = [...seen.values()].sort((a, b) => a.format_id - b.format_id || a.entry_no - b.entry_no);
  return { default_start_at: def, plan: list.map((x, i) => ({ format: x.format, entry_no: x.entry_no, slot: Math.floor(i / fx.courts), court: (i % fx.courts) + 1,
    start_at: new Date(base.getTime() + Math.floor(i / fx.courts) * fx.match_minutes * MIN) })) };
}

async function board(tid, season) {
  const fixture = await getFixture(tid, undefined, season);
  if (!fixture) return null;
  const teams = (await query('SELECT id, name FROM teams WHERE tournament_id=$1 ORDER BY id', [tid])).rows;
  const matches = await loadMatches(tid, fixture.match_minutes, fixture.season);
  const table = standings(teams, matches);
  const league = matches.filter((m) => m.stage === 'league');
  return {
    fixture: { status: fixture.status, courts: fixture.courts, match_minutes: fixture.match_minutes, start_at: fixture.start_at, finalized_at: fixture.finalized_at,
      final_start_at: fixture.final_start_at, season: fixture.season, ...(await leagueStats(tid, fixture.season)) },
    final_plan: finalPlan(fixture, matches),
    matches, standings: table,
    league_done: league.length > 0 && league.every((m) => m.status === 'completed'),
    final: finalResult(matches, fixture, teams),
    teams,
  };
}

// ---------- admin: fixture ----------
r.get('/admin/tournaments/:tid/fixture', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const formats = (await query('SELECT * FROM game_formats WHERE tournament_id=$1 ORDER BY id', [t.id])).rows;
  const teams = (await query('SELECT id, name FROM teams WHERE tournament_id=$1 ORDER BY id', [t.id])).rows;
  const filled = (await query(
    `SELECT l.team_id, COUNT(DISTINCT (l.format_id, l.entry_no))::int AS n FROM lineup_entries l JOIN teams m ON m.id=l.team_id WHERE m.tournament_id=$1 GROUP BY 1`, [t.id])).rows;
  const expected = formats.reduce((a, f) => a + f.entries, 0);
  const readiness = { formats: formats.length, expected_entries: expected,
    teams: teams.map((x) => ({ ...x, allocated: (filled.find((f) => f.team_id === x.id) || { n: 0 }).n })) };
  const current = t.current_season;
  const season = Math.min(Math.max(Number(req.query.season) || current, 1), current);
  const b = await board(t.id, season);
  const have = (await query('SELECT season, status FROM fixtures WHERE tournament_id=$1 ORDER BY season', [t.id])).rows;
  const seasons = Array.from({ length: current }, (_, i) => ({ season: i + 1, status: (have.find((x) => x.season === i + 1) || {}).status || null }));
  res.json({ ...(b || { fixture: null, matches: [], standings: [], league_done: false, final: null, teams }), readiness, season, current_season: current, seasons });
}));

r.post('/admin/tournaments/:tid/fixture/generate', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const courts = Number(req.body.courts), minutes = Number(req.body.match_minutes || 20), start = new Date(req.body.start_at);
  if (!Number.isInteger(courts) || courts < 1 || courts > 30) throw new HttpError(400, 'Number of courts must be between 1 and 30');
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) throw new HttpError(400, 'Match duration must be between 5 and 180 minutes');
  if (isNaN(start)) throw new HttpError(400, 'Choose the start date and time of the first match');
  const info = await tx(async (c) => {
    await c.query('SELECT 1 FROM tournaments WHERE id=$1 FOR UPDATE', [t.id]);
    const fx = await getFixture(t.id, c);
    if (fx && fx.status === 'final') throw new HttpError(409, 'The fixture is already finalized');
    const season = t.current_season;
    const teamIds = (await c.query('SELECT id FROM teams WHERE tournament_id=$1 ORDER BY id', [t.id])).rows.map((x) => x.id);
    if (teamIds.length < 2) throw new HttpError(409, 'Create at least 2 teams first');
    const list = await buildMatches(c, t.id, teamIds);
    if (!list.length) throw new HttpError(409, 'No matches can be created yet. Two teams need players allocated to the same game format (Teams tab, or the team owners).');
    await c.query("DELETE FROM matches WHERE tournament_id=$1 AND stage='league' AND season=$2", [t.id, season]);
    await c.query(
      `INSERT INTO fixtures (tournament_id, season, status, courts, match_minutes, start_at, generated_at) VALUES ($1,$5,'draft',$2,$3,$4,now())
       ON CONFLICT (tournament_id, season) DO UPDATE SET status='draft', courts=$2, match_minutes=$3, start_at=$4, generated_at=now(), finalized_at=NULL, champion_team_id=NULL, final_start_at=NULL`,
      [t.id, courts, minutes, start, season]);
    return insertMatches(c, t.id, 'league', list, courts, start, minutes, 0, { season });
  });
  res.json({ ok: true, slots: info.slots });
}));

r.post('/admin/tournaments/:tid/fixture/finalize', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const fx = await getFixture(t.id);
  if (!fx) throw new HttpError(409, 'Generate a fixture first');
  if (fx.status === 'final') throw new HttpError(409, 'The fixture is already finalized');
  await query("UPDATE fixtures SET status='final', finalized_at=now() WHERE tournament_id=$1 AND season=$2", [t.id, fx.season]);
  res.json({ ok: true });
}));

// ---------- the final between the top 2 teams ----------
// Creates (or re-creates) the final matches. Throws HttpError when it cannot be created yet.
async function createFinalIn(c, tid, startOverride) {
  const fx = await getFixture(tid, c);
  if (!fx || fx.status !== 'final') throw new HttpError(409, 'Finalize the fixture first');
  const b = await board(tid, fx.season);
  if (!b.league_done) throw new HttpError(409, 'All league matches must be completed before the final');
  const started = b.matches.some((m) => m.stage === 'final' && m.status !== 'scheduled');
  if (started) throw new HttpError(409, 'The final has already started');
  const top = b.standings.slice(0, 2).map((x) => x.team_id);
  if (top.length < 2) throw new HttpError(409, 'Two teams are needed for a final');
  const list = await buildMatches(c, tid, top);
  if (!list.length) throw new HttpError(409, 'The top two teams have no game format in common');
  const lastSlot = Math.max(...b.matches.filter((m) => m.stage === 'league').map((m) => m.slot));
  // the final follows the league straight away; it is packed onto all available courts, so (unlike inside a stage) players
  // of the last league slot may play in the first final slot — a rest slot there would leave courts idle
  const offset = lastSlot + 1;
  const base = startOverride && !isNaN(new Date(startOverride)) ? new Date(startOverride)
    : fx.final_start_at ? new Date(fx.final_start_at) : new Date(new Date(fx.start_at).getTime() + offset * fx.match_minutes * MIN);
  await c.query("DELETE FROM matches WHERE tournament_id=$1 AND stage='final' AND season=$2", [tid, fx.season]);
  await insertMatches(c, tid, 'final', list, fx.courts, base, fx.match_minutes, offset, { season: fx.season });
  await c.query('UPDATE fixtures SET champion_team_id=NULL WHERE tournament_id=$1 AND season=$2', [tid, fx.season]);
}

r.post('/admin/tournaments/:tid/fixture/final', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  await tx((c) => createFinalIn(c, t.id, req.body && req.body.start_at));
  res.json({ ok: true });
}));

// Called after every score change. The final is created by itself when the last league match completes, and removed again
// (while none of its matches has started) if a league result is undone or reset, because the top two may then change.
async function reconcileFinal(tid) {
  try {
    await tx(async (c) => {
      await c.query('SELECT 1 FROM tournaments WHERE id=$1 FOR UPDATE', [tid]);
      const fx = await getFixture(tid, c);
      if (!fx || fx.status !== 'final') return;
      const b = await board(tid, fx.season);
      const finals = b.matches.filter((m) => m.stage === 'final');
      if (b.league_done && !finals.length) { try { await createFinalIn(c, tid); } catch (e) { if (!(e instanceof HttpError)) throw e; } }
      else if (!b.league_done && finals.length && finals.every((m) => m.status === 'scheduled'))
        await c.query("DELETE FROM matches WHERE tournament_id=$1 AND stage='final' AND season=$2", [tid, fx.season]);
    });
  } catch (e) { console.error('final auto-schedule failed:', e.message); }
}

// Choose when the final starts (null = straight after the league). Also moves final matches that were already created.
r.post('/admin/tournaments/:tid/fixture/final-schedule', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const raw = req.body && req.body.start_at;
  const at = raw ? new Date(raw) : null;
  if (raw && isNaN(at)) throw new HttpError(400, 'Choose a valid date and time for the final');
  await tx(async (c) => {
    const fx = await getFixture(t.id, c);
    if (!fx) throw new HttpError(409, 'Generate a fixture first');
    const league = (await c.query("SELECT MAX(slot) AS s FROM matches WHERE tournament_id=$1 AND stage='league' AND season=$2", [t.id, fx.season])).rows[0].s;
    if (league === null) throw new HttpError(409, 'Generate the league fixture first');
    const leagueEnd = new Date(new Date(fx.start_at).getTime() + (league + 1) * fx.match_minutes * MIN);
    if (at && at < leagueEnd) throw new HttpError(400, 'The final cannot start before the league ends');
    await c.query('UPDATE fixtures SET final_start_at=$1 WHERE tournament_id=$2 AND season=$3', [at, t.id, fx.season]);
    const base = at || leagueEnd;
    const first = (await c.query("SELECT MIN(slot) AS s FROM matches WHERE tournament_id=$1 AND stage='final' AND season=$2", [t.id, fx.season])).rows[0].s;
    if (first !== null) await c.query(
      `UPDATE matches SET start_at = $1::timestamptz + ((slot - $2) * $3) * interval '1 minute' WHERE tournament_id=$4 AND stage='final' AND status='scheduled' AND season=$5`,
      [base, first, fx.match_minutes, t.id, fx.season]);
  });
  res.json({ ok: true });
}));

// exact tie in the final (same wins and same margin): the super admin declares the winner
r.post('/admin/tournaments/:tid/fixture/champion', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const b = await board(t.id, t.current_season);
  if (!b || !b.final || !b.final.tie) throw new HttpError(409, 'There is no tied final to decide');
  if (!b.final.teams.some((x) => x.team_id === Number(req.body.team_id))) throw new HttpError(400, 'Pick one of the two finalists');
  await query('UPDATE fixtures SET champion_team_id=$1 WHERE tournament_id=$2 AND season=$3', [req.body.team_id, t.id, t.current_season]);
  res.json({ ok: true });
}));

// ---------- admin: live scoring ----------
async function lockMatch(c, req) {
  const t = await loadTournament(req, c);
  const m = (await c.query('SELECT * FROM matches WHERE id=$1 AND tournament_id=$2 FOR UPDATE', [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Match not found');
  if (m.season !== t.current_season) throw new HttpError(409, 'This match belongs to a past season, which is closed');
  const fx = await getFixture(t.id, c, m.season);
  if (!fx || fx.status !== 'final') throw new HttpError(409, 'The fixture is not finalized');
  return { t, m };
}
const sidesOf = async (c, id) => (await c.query('SELECT side FROM match_points WHERE match_id=$1 ORDER BY seq', [id])).rows.map((x) => x.side);

// writes the result onto the match row (completes it, or reopens it after an undo)
async function sync(c, m) {
  const s = replay(await sidesOf(c, m.id), m.sets, m);
  if (s.winner) {
    const winner = s.winner === 'a' ? m.team_a_id : m.team_b_id;
    await c.query(`UPDATE matches SET status='completed', winner_team_id=$2, games_a=$3, games_b=$4, points_a=$5, points_b=$6, margin=$7, finished_at=now() WHERE id=$1`,
      [m.id, winner, s.games_a, s.games_b, s.points_a, s.points_b, Math.abs(s.points_a - s.points_b)]);
  } else {
    await c.query(`UPDATE matches SET status='live', winner_team_id=NULL, games_a=$2, games_b=$3, points_a=0, points_b=0, margin=0, finished_at=NULL WHERE id=$1`,
      [m.id, s.games_a, s.games_b]);
  }
}
const matchOut = async (tid, id) => {
  const season = (await query('SELECT season FROM matches WHERE id=$1', [id])).rows[0].season;
  return (await loadMatches(tid, (await getFixture(tid, undefined, season)).match_minutes, season)).find((x) => x.id === Number(id));
};

r.post('/admin/tournaments/:tid/matches/:mid/start', requireScoring, wrap(async (req, res) => {
  await tx(async (c) => {
    const { m } = await lockMatch(c, req);
    if (m.status !== 'scheduled') throw new HttpError(409, 'This match has already been started');
    const busy = (await c.query(
      `SELECT p.name FROM match_players a JOIN match_players b ON b.player_id=a.player_id AND b.match_id<>a.match_id
       JOIN matches o ON o.id=b.match_id AND o.status='live' JOIN players p ON p.id=a.player_id WHERE a.match_id=$1 LIMIT 1`, [m.id])).rows[0];
    if (busy) throw new HttpError(409, `${busy.name} is still playing another match`);
    const sets = req.body && req.body.sets !== undefined ? Number(req.body.sets) : 1;
    if (![1, 3, 5].includes(sets)) throw new HttpError(400, 'Number of sets must be 1, 3 or 5');
    const b = req.body || {};
    const num = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));
    const points_to = num(b.points_to, 21), cap_at = num(b.cap_at, 30), interval_at = num(b.interval_at, 11);
    if (!Number.isInteger(points_to) || points_to < 5 || points_to > 99) throw new HttpError(400, 'Game to must be a whole number from 5 to 99');
    if (!Number.isInteger(cap_at) || cap_at < points_to || cap_at > 99) throw new HttpError(400, 'Golden point (cap at) must be a whole number from the game-to value up to 99');
    if (!Number.isInteger(interval_at) || interval_at < 0 || interval_at >= points_to) throw new HttpError(400, 'Interval must be a whole number below the game-to value (0 for no interval)');
    await c.query("UPDATE matches SET status='live', started_at=now(), sets=$2, points_to=$3, cap_at=$4, interval_at=$5 WHERE id=$1", [m.id, sets, points_to, cap_at, interval_at]);
  });
  res.json(await matchOut(req.params.tid, req.params.mid));
}));

r.post('/admin/tournaments/:tid/matches/:mid/point', requireScoring, wrap(async (req, res) => {
  const side = req.body.side;
  if (side !== 'a' && side !== 'b') throw new HttpError(400, 'side must be a or b');
  await tx(async (c) => {
    const { m } = await lockMatch(c, req);
    if (m.status !== 'live') throw new HttpError(409, 'The match is not live');
    const seq = (await c.query('SELECT COALESCE(MAX(seq),0)+1 AS n FROM match_points WHERE match_id=$1', [m.id])).rows[0].n;
    await c.query('INSERT INTO match_points (match_id, seq, side) VALUES ($1,$2,$3)', [m.id, seq, side]);
    await sync(c, m);
  });
  await reconcileFinal(Number(req.params.tid));
  res.json(await matchOut(req.params.tid, req.params.mid));
}));

r.post('/admin/tournaments/:tid/matches/:mid/undo', requireScoring, wrap(async (req, res) => {
  await tx(async (c) => {
    const { m } = await lockMatch(c, req);
    if (m.status === 'scheduled') throw new HttpError(409, 'The match has not started');
    const last = (await c.query('SELECT id FROM match_points WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [m.id])).rows[0];
    if (!last) throw new HttpError(409, 'There is no point to undo');
    await c.query('DELETE FROM match_points WHERE id=$1', [last.id]);
    await sync(c, m);
  });
  await reconcileFinal(Number(req.params.tid));
  res.json(await matchOut(req.params.tid, req.params.mid));
}));

r.post('/admin/tournaments/:tid/matches/:mid/reset', requireManager, wrap(async (req, res) => {
  await tx(async (c) => {
    const { m } = await lockMatch(c, req);
    await c.query('DELETE FROM match_points WHERE match_id=$1', [m.id]);
    await c.query(`UPDATE matches SET status='scheduled', winner_team_id=NULL, games_a=0, games_b=0, points_a=0, points_b=0, margin=0, started_at=NULL, finished_at=NULL WHERE id=$1`, [m.id]);
  });
  await reconcileFinal(Number(req.params.tid));
  res.json(await matchOut(req.params.tid, req.params.mid));
}));

// ---------- public live board (no login) ----------
r.get('/public/live', wrap(async (req, res) => {
  const only = Number(req.query.tournament) || null;
  const ts = (await query(
    `SELECT t.id, t.name, t.venue, t.start_date, MAX(f.season) AS season FROM tournaments t JOIN fixtures f ON f.tournament_id=t.id
     WHERE f.status='final' ${only ? 'AND t.id=$1' : ''} GROUP BY t.id ORDER BY t.id DESC`, only ? [only] : [])).rows;
  const out = [];
  for (const t of ts) {
    const b = await board(t.id, t.season); // the latest season that has a published fixture
    t.previous_champion = t.season > 1 ? (await seasonChampions(t.id, t.season)).slice(-1)[0] : null; // winner of the season before it
    out.push({ tournament: t, fixture: b.fixture, matches: b.matches, standings: b.standings, league_done: b.league_done, final: b.final });
  }
  res.json(out);
}));

// ---------- seasons ----------
// Once the final is completed (and a tie decided), the coordinator can open the next season with the same teams:
// no auction, squads and line-ups carry over, and a fresh fixture is generated, finalized and scored the same way.
r.post('/admin/tournaments/:tid/seasons', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const season = await tx(async (c) => {
    await c.query('SELECT 1 FROM tournaments WHERE id=$1 FOR UPDATE', [t.id]);
    const cur = await curSeason(t.id, c);
    const fx = await getFixture(t.id, c, cur);
    if (!fx || fx.status !== 'final') throw new HttpError(409, 'Finalize the fixture and play the tournament first');
    const b = await board(t.id, cur);
    if (!b.final || !b.final.done) throw new HttpError(409, 'The final must be completed before a new season can start');
    if (!b.final.champion) throw new HttpError(409, 'The final is tied: decide the champion first');
    return (await c.query('UPDATE tournaments SET current_season=current_season+1 WHERE id=$1 RETURNING current_season', [t.id])).rows[0].current_season;
  });
  res.status(201).json({ ok: true, season });
}));

// Champion and runner-up of every finished season before `upTo` (so the page can show last season's winner).
async function seasonChampions(tid, upTo) {
  const out = [];
  for (let s = 1; s < upTo; s++) {
    const b = await board(tid, s);
    const f = b && b.final;
    out.push({ season: s, champion: f && f.champion ? f.champion.team : null, runner_up: f && f.runner_up ? f.runner_up.team : null });
  }
  return out;
}

module.exports = r;
module.exports.board = board;
module.exports.seasonChampions = seasonChampions;
