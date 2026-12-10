const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, tx } = require('./db');
const { requireAuth, requireManager, requireTeam } = require('./auth');
const { HttpError, wrap, loadTournament, posInt } = require('./util');
const { sendTeamCredentials } = require('./mail');

const r = express.Router();

// 10 characters, no look-alikes (0/O, 1/l/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const genPassword = () => Array.from(crypto.randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join('');
const validEmail = (e) => /^\S+@\S+\.\S+$/.test(e);
const validUser = (u) => /^[A-Za-z0-9._-]{3,30}$/.test(u);

function parseTeamInput(body) {
  const name = String(body.name || '').trim();
  const max = posInt(body.max_players);
  const username = String(body.username || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  return { name, max, username, email };
}
function checkLogin({ username, email }) {
  if (!validUser(username)) throw new HttpError(400, 'Username must be 3–30 characters: letters, numbers, dot, dash or underscore');
  if (!validEmail(email)) throw new HttpError(400, 'A valid team email is required');
}
const dupMessage = (e) => (e.constraint && e.constraint.includes('users') ? 'Username already taken' : 'Team name already exists');
// what the API returns after credentials were generated: the password itself only when it could NOT be emailed
const credsResult = (mail, password) => ({ emailed: mail.sent, ...(mail.sent ? {} : { email_error: mail.error, password }) });

// ---------- teams (admin) ----------
// Existing team logins a coordinator may bring into a tournament: the super admin sees all, an admin the teams of their own tournaments.
// ?tournament=ID leaves out teams that already play in that tournament.
r.get('/admin/team-accounts', requireManager, wrap(async (req, res) => {
  const tid = Number(req.query.tournament) || 0;
  const all = req.user.role === 'super_admin';
  res.json((await query(
    `SELECT u.id, u.username,
            (SELECT m.name FROM teams m WHERE m.user_id=u.id ORDER BY m.id DESC LIMIT 1) AS team_name,
            (SELECT m.email FROM teams m WHERE m.user_id=u.id ORDER BY m.id DESC LIMIT 1) AS email,
            (SELECT array_agg(t.name ORDER BY t.id) FROM teams m JOIN tournaments t ON t.id=m.tournament_id WHERE m.user_id=u.id) AS tournaments
     FROM users u
     WHERE u.role='team'
       AND ($2 OR EXISTS (SELECT 1 FROM teams m JOIN tournaments t ON t.id=m.tournament_id WHERE m.user_id=u.id AND t.created_by=$1))
       AND NOT EXISTS (SELECT 1 FROM teams m WHERE m.user_id=u.id AND m.tournament_id=$3)
       AND EXISTS (SELECT 1 FROM teams m WHERE m.user_id=u.id)
     ORDER BY lower(u.username)`, [req.user.id, all, tid])).rows);
}));

async function addExistingTeam(req, res, t) {
  const { name, max } = parseTeamInput(req.body);
  if (!name || !max) throw new HttpError(400, 'Team name and max players (positive number) are required');
  const uid = posInt(req.body.existing_user_id);
  const all = req.user.role === 'super_admin';
  const acc = uid && (await query(
    `SELECT u.id, u.username, (SELECT m.email FROM teams m WHERE m.user_id=u.id ORDER BY m.id DESC LIMIT 1) AS email
     FROM users u WHERE u.id=$1 AND u.role='team'
       AND ($3 OR EXISTS (SELECT 1 FROM teams m JOIN tournaments x ON x.id=m.tournament_id WHERE m.user_id=u.id AND x.created_by=$2))`,
    [uid, req.user.id, all])).rows[0];
  if (!acc) throw new HttpError(404, 'That team was not found');
  if ((await query('SELECT 1 FROM teams WHERE tournament_id=$1 AND user_id=$2', [t.id, acc.id])).rowCount)
    throw new HttpError(409, 'That team already plays in this tournament');
  let team;
  try {
    team = (await query(
      'INSERT INTO teams (tournament_id, name, max_players, purse_total, purse_remaining, email, user_id) VALUES ($1,$2,$3,$4,$4,$5,$6) RETURNING *',
      [t.id, name, max, t.team_purse, acc.email, acc.id])).rows[0];
  } catch (e) { if (e.code === '23505') throw new HttpError(409, 'Team name already exists'); throw e; }
  res.status(201).json({ ...team, username: acc.username, existing: true });
}

r.post('/admin/tournaments/:tid/teams', wrap(async (req, res) => {
  const t = await loadTournament(req);
  if (req.body && req.body.existing_user_id) return addExistingTeam(req, res, t);
  const { name, max, username, email } = parseTeamInput(req.body);
  if (!name || !max) throw new HttpError(400, 'Team name and max players (positive number) are required');
  checkLogin({ username, email });
  const password = genPassword();
  let team;
  try {
    team = await tx(async (c) => {
      const u = (await c.query("INSERT INTO users (username, name, password_hash, role) VALUES ($1,$2,$3,'team') RETURNING id",
        [username, name, await bcrypt.hash(password, 10)])).rows[0];
      return (await c.query(
        'INSERT INTO teams (tournament_id, name, max_players, purse_total, purse_remaining, email, user_id) VALUES ($1,$2,$3,$4,$4,$5,$6) RETURNING *',
        [t.id, name, max, t.team_purse, email, u.id])).rows[0];
    });
  } catch (e) { if (e.code === '23505') throw new HttpError(409, dupMessage(e)); throw e; }
  const mail = await sendTeamCredentials({ to: email, teamName: name, tournament: t.name, username, password });
  res.status(201).json({ ...team, username, ...credsResult(mail, password) });
}));

r.put('/admin/tournaments/:tid/teams/:mid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const { name, max, username, email } = parseTeamInput(req.body);
  if (!name || !max) throw new HttpError(400, 'Invalid input');
  const cur = (await query('SELECT * FROM teams WHERE id=$1 AND tournament_id=$2', [req.params.mid, t.id])).rows[0];
  if (!cur) throw new HttpError(404, 'Team not found');
  const have = (await query('SELECT COUNT(*)::int n FROM players WHERE team_id=$1', [cur.id])).rows[0].n;
  if (max < have) throw new HttpError(409, `Team already has ${have} players`);
  checkLogin({ username, email });
  let password = null, team;
  try {
    team = await tx(async (c) => {
      let userId = cur.user_id;
      const shared = userId && (await c.query('SELECT 1 FROM teams WHERE user_id=$1 AND id<>$2', [userId, cur.id])).rowCount > 0;
      if (shared) { /* the login is shared with other tournaments: only this tournament's team name / size / email change */ }
      else if (!userId) { // older team without a login: create one now
        password = genPassword();
        userId = (await c.query("INSERT INTO users (username, name, password_hash, role) VALUES ($1,$2,$3,'team') RETURNING id",
          [username, name, await bcrypt.hash(password, 10)])).rows[0].id;
      } else {
        await c.query('UPDATE users SET username=$1, name=$2 WHERE id=$3', [username, name, userId]);
      }
      return (await c.query('UPDATE teams SET name=$1, max_players=$2, email=$3, user_id=$4 WHERE id=$5 RETURNING *', [name, max, email, userId, cur.id])).rows[0];
    });
  } catch (e) { if (e.code === '23505') throw new HttpError(409, dupMessage(e)); throw e; }
  let extra = {};
  if (password) extra = credsResult(await sendTeamCredentials({ to: email, teamName: name, tournament: t.name, username, password }), password);
  const uname = team.user_id ? (await query('SELECT username FROM users WHERE id=$1', [team.user_id])).rows[0].username : username;
  res.json({ ...team, username: uname, ...extra });
}));

// Admin (own tournaments) or super admin: clear a team's lockout.
r.post('/admin/tournaments/:tid/teams/:mid/unlock', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const m = (await query('SELECT user_id FROM teams WHERE id=$1 AND tournament_id=$2', [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Team not found');
  if (m.user_id) await query('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=$1', [m.user_id]);
  res.json({ ok: true });
}));

r.post('/admin/tournaments/:tid/teams/:mid/reset-password', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const m = (await query('SELECT m.*, u.username FROM teams m LEFT JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.tournament_id=$2', [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Team not found');
  if (!m.user_id || !m.email) throw new HttpError(409, 'This team has no login yet. Edit the team and add a username and email.');
  const password = genPassword();
  await query('UPDATE users SET password_hash=$1, failed_attempts=0, locked_until=NULL WHERE id=$2', [await bcrypt.hash(password, 10), m.user_id]);
  const mail = await sendTeamCredentials({ to: m.email, teamName: m.name, tournament: t.name, username: m.username, password, reset: true });
  res.json(credsResult(mail, password));
}));

r.delete('/admin/tournaments/:tid/teams/:mid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const m = (await query('SELECT * FROM teams WHERE id=$1 AND tournament_id=$2', [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Team not found');
  const have = (await query('SELECT COUNT(*)::int n FROM players WHERE team_id=$1', [m.id])).rows[0].n;
  if (have) throw new HttpError(409, 'Cannot delete a team that has bought players');
  await tx(async (c) => {
    await c.query('DELETE FROM teams WHERE id=$1', [m.id]);
    if (m.user_id && !(await c.query('SELECT 1 FROM teams WHERE user_id=$1', [m.user_id])).rowCount)
      await c.query("DELETE FROM users WHERE id=$1 AND role='team'", [m.user_id]);
  });
  res.json({ ok: true });
}));

// ---------- game formats ----------
const GENDERS = ['Any', 'Male', 'Female', 'Mixed'];
function parseFormat(b) {
  const name = String(b.name || '').trim();
  const team_size = posInt(b.team_size) || 0, entries = posInt(b.entries) || 0;
  const gender = GENDERS.includes(b.gender) ? b.gender : 'Any';
  if (!name) throw new HttpError(400, 'Game format name is required');
  if (team_size < 1 || team_size > 4) throw new HttpError(400, 'Players per entry must be between 1 and 4');
  if (entries < 1 || entries > 20) throw new HttpError(400, 'Entries per team must be between 1 and 20');
  if (gender === 'Mixed' && team_size !== 2) throw new HttpError(400, 'A Mixed format needs exactly 2 players per entry (1 man + 1 woman)');
  return { name, team_size, entries, gender };
}

r.get('/admin/tournaments/:tid/formats', wrap(async (req, res) => {
  const t = await loadTournament(req);
  res.json((await query('SELECT * FROM game_formats WHERE tournament_id=$1 ORDER BY id', [t.id])).rows);
}));

r.post('/admin/tournaments/:tid/formats', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const f = parseFormat(req.body);
  try {
    res.status(201).json((await query(
      'INSERT INTO game_formats (tournament_id, name, team_size, entries, gender) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [t.id, f.name, f.team_size, f.entries, f.gender])).rows[0]);
  } catch (e) { if (e.code === '23505') throw new HttpError(409, 'A game format with this name already exists'); throw e; }
}));

r.put('/admin/tournaments/:tid/formats/:fid', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const f = parseFormat(req.body);
  const old = (await query('SELECT * FROM game_formats WHERE id=$1 AND tournament_id=$2', [req.params.fid, t.id])).rows[0];
  if (!old) throw new HttpError(404, 'Game format not found');
  try {
    const row = await tx(async (c) => {
      // changing the shape of a format invalidates the line-ups already chosen for it
      if (old.team_size !== f.team_size || old.gender !== f.gender) await c.query('DELETE FROM lineup_entries WHERE format_id=$1', [old.id]);
      else if (f.entries < old.entries) await c.query('DELETE FROM lineup_entries WHERE format_id=$1 AND entry_no>$2', [old.id, f.entries]);
      return (await c.query('UPDATE game_formats SET name=$1, team_size=$2, entries=$3, gender=$4 WHERE id=$5 RETURNING *',
        [f.name, f.team_size, f.entries, f.gender, old.id])).rows[0];
    });
    res.json(row);
  } catch (e) { if (e.code === '23505') throw new HttpError(409, 'A game format with this name already exists'); throw e; }
}));

r.delete('/admin/tournaments/:tid/formats/:fid', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const used = (await query('SELECT 1 FROM matches WHERE format_id=$1 LIMIT 1', [req.params.fid])).rowCount;
  if (used) throw new HttpError(409, 'Matches have already been created for this game format');
  await query('DELETE FROM game_formats WHERE id=$1 AND tournament_id=$2', [req.params.fid, t.id]);
  res.json({ ok: true });
}));

// ---------- line-ups ----------
async function roster(teamId) {
  return (await query(
    `SELECT p.id, p.name, p.gender, p.sold_price, k.name AS category_name FROM players p JOIN categories k ON k.id=p.category_id
     WHERE p.team_id=$1 ORDER BY p.sold_price DESC, p.name`, [teamId])).rows;
}
async function lineupFor(tid, teamId) {
  const formats = (await query('SELECT * FROM game_formats WHERE tournament_id=$1 ORDER BY id', [tid])).rows;
  const rows = (await query(
    `SELECT l.format_id, l.entry_no, p.id, p.name, p.gender FROM lineup_entries l JOIN players p ON p.id=l.player_id
     WHERE l.team_id=$1 ORDER BY l.entry_no, l.id`, [teamId])).rows;
  return formats.map((f) => {
    const byEntry = {};
    rows.filter((x) => x.format_id === f.id).forEach((x) => { (byEntry[x.entry_no] ||= []).push({ id: x.id, name: x.name, gender: x.gender }); });
    return { ...f, lineup: Object.keys(byEntry).map(Number).sort((a, b) => a - b).map((n) => ({ entry_no: n, players: byEntry[n] })) };
  });
}

// super admin / owning admin: look into one team
r.get('/admin/tournaments/:tid/teams/:mid/lineup', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const m = (await query('SELECT m.id, m.name, m.max_players, m.purse_total, m.purse_remaining, m.email, u.username FROM teams m LEFT JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.tournament_id=$2',
    [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Team not found');
  res.json({ team: m, players: await roster(m.id), formats: await lineupFor(t.id, m.id) });
}));

// super admin: allocate players to game formats on behalf of a team owner (allowed at any stage, so mistakes can be fixed)
r.put('/admin/tournaments/:tid/teams/:mid/lineup', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const m = (await query('SELECT id, tournament_id FROM teams WHERE id=$1 AND tournament_id=$2', [req.params.mid, t.id])).rows[0];
  if (!m) throw new HttpError(404, 'Team not found');
  res.json(await saveLineup(m, req.body));
}));

// ---------- team owner portal ----------
r.use('/team', requireAuth, requireTeam);
const myTeams = async (req, tid) => (await query(
  `SELECT m.*, t.name AS tournament_name, t.venue, t.start_date, t.description, t.current_season, a.status AS auction_status
   FROM teams m JOIN tournaments t ON t.id=m.tournament_id LEFT JOIN auctions a ON a.tournament_id=t.id
   WHERE m.user_id=$1 ${tid ? 'AND m.tournament_id=$2' : ''} ORDER BY m.id DESC`, tid ? [req.user.id, tid] : [req.user.id])).rows;
// a login can play in several tournaments: ?tournament=ID picks one (default: the newest)
const myTeam = async (req) => {
  const m = (await myTeams(req, Number(req.query.tournament) || 0))[0];
  if (!m) throw new HttpError(404, 'No team is linked to this account');
  return m;
};

r.get('/team/tournaments', wrap(async (req, res) => {
  const ms = await myTeams(req);
  if (!ms.length) throw new HttpError(404, 'No team is linked to this account');
  const out = [];
  for (const m of ms) {
    const n = (await query('SELECT COUNT(*)::int n FROM teams WHERE tournament_id=$1', [m.tournament_id])).rows[0].n;
    out.push({ id: m.tournament_id, name: m.tournament_name, venue: m.venue, start_date: m.start_date, auction_status: m.auction_status,
      team_name: m.name, player_count: (await roster(m.id)).length, team_count: n });
  }
  res.json(out);
}));

r.get('/team/tournament', wrap(async (req, res) => {
  const m = await myTeam(req);
  res.json({
    tournament: { id: m.tournament_id, name: m.tournament_name, venue: m.venue, start_date: m.start_date, description: m.description, auction_status: m.auction_status,
      current_season: m.current_season, previous_champion: m.current_season > 1 ? (await require('./routes_fixture').seasonChampions(m.tournament_id, m.current_season)).slice(-1)[0] : null },
    team: { id: m.id, name: m.name, max_players: m.max_players, purse_total: m.purse_total, purse_remaining: m.purse_remaining },
    players: await roster(m.id),
    formats: await lineupFor(m.tournament_id, m.id),
    can_allocate: m.auction_status === 'completed',
  });
}));

// Validates and stores one game format's line-up for a team (used by the team owner and by the super admin).
async function saveLineup(team, body) {
  const fx = (await query(
    'SELECT f.status FROM fixtures f JOIN tournaments t ON t.id=f.tournament_id AND f.season=t.current_season WHERE f.tournament_id=$1', [team.tournament_id])).rows[0];
  if (fx && fx.status === 'final') throw new HttpError(409, 'The fixture is finalized, so line-ups are locked');
  const fmt = (await query('SELECT * FROM game_formats WHERE id=$1 AND tournament_id=$2', [body.format_id, team.tournament_id])).rows[0];
  if (!fmt) throw new HttpError(404, 'Game format not found');
  const entries = (Array.isArray(body.entries) ? body.entries : [])
    .map((e) => (Array.isArray(e) ? e.map(Number).filter(Boolean) : [])).filter((e) => e.length);
  if (entries.length > fmt.entries) throw new HttpError(400, `${fmt.name} allows at most ${fmt.entries} entr${fmt.entries === 1 ? 'y' : 'ies'}`);
  const mine = new Map((await roster(team.id)).map((p) => [p.id, p]));
  const seen = new Set();
  for (const e of entries) {
    if (e.length !== fmt.team_size) throw new HttpError(400, `Each ${fmt.name} entry needs exactly ${fmt.team_size} player${fmt.team_size > 1 ? 's' : ''}`);
    for (const id of e) {
      if (!mine.has(id)) throw new HttpError(400, 'Players can only be picked from the own squad of this team');
      if (seen.has(id)) throw new HttpError(400, 'A player can be picked only once per game format');
      seen.add(id);
    }
    const g = e.map((id) => mine.get(id).gender);
    if (fmt.gender === 'Male' && g.some((x) => x !== 'Male')) throw new HttpError(400, `${fmt.name} is for male players only`);
    if (fmt.gender === 'Female' && g.some((x) => x !== 'Female')) throw new HttpError(400, `${fmt.name} is for female players only`);
    if (fmt.gender === 'Mixed' && !(g.includes('Male') && g.includes('Female'))) throw new HttpError(400, `${fmt.name} needs one male and one female player per entry`);
  }
  await tx(async (c) => {
    await c.query('DELETE FROM lineup_entries WHERE team_id=$1 AND format_id=$2', [team.id, fmt.id]);
    for (let i = 0; i < entries.length; i++)
      for (const pid of entries[i]) await c.query('INSERT INTO lineup_entries (team_id, format_id, entry_no, player_id) VALUES ($1,$2,$3,$4)', [team.id, fmt.id, i + 1, pid]);
  });
  return { formats: await lineupFor(team.tournament_id, team.id) };
}

r.put('/team/lineup', wrap(async (req, res) => {
  const m = await myTeam(req);
  if (m.auction_status !== 'completed') throw new HttpError(409, 'You can allocate players once the auction is finished');
  res.json(await saveLineup(m, req.body));
}));

// ---------- team owner: live auction ----------
const auctionApi = require('./auction');
const teamAuctionState = async (req) => { const m = await myTeam(req); return { m, state: await auctionApi.teamState(m.tournament_id, m.id) }; };
r.get('/team/auction', wrap(async (req, res) => { res.json((await teamAuctionState(req)).state); }));
r.get('/team/auction/stream', wrap(async (req, res) => { const m = await myTeam(req); auctionApi.subscribe(m.tournament_id, req, res); }));
r.post('/team/auction/bid', wrap(async (req, res) => {
  const m = await myTeam(req);
  await auctionApi.bidTx(m.tournament_id, m.id);
  res.json({ ...(await auctionApi.teamState(m.tournament_id, m.id)), notice: '' });
}));
r.post('/team/auction/optout', wrap(async (req, res) => {
  const m = await myTeam(req);
  const notices = await auctionApi.optOutTx(m.tournament_id, m.id);
  res.json({ ...(await auctionApi.teamState(m.tournament_id, m.id)), notice: notices.join(' ') });
}));

module.exports = r;
