const express = require('express');
const bcrypt = require('bcryptjs');
const { query, tx } = require('./db');
const { sign, requireAuth, requireManager, requireStaff } = require('./auth');
const { HttpError, wrap, loadTournament, posInt } = require('./util');

const r = express.Router();
const DEFAULT_CATEGORIES = ['Captain', 'Pro', 'Intermediate', 'Beginner'];

// ---------- auth ----------
const MAX_ATTEMPTS = 3, LOCK_MINUTES = 30;
r.post('/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  let u = (await query('SELECT * FROM users WHERE username=$1', [String(username || '').trim()])).rows[0];
  // Lockout applies to admins, scorers and teams (not the super admin, so the account that can unlock others can't be locked out).
  const guarded = u && u.role !== 'super_admin';
  if (guarded && u.locked_until) {
    const left = new Date(u.locked_until) - Date.now();
    if (left > 0) throw new HttpError(423, `This account is locked after too many wrong passwords. Try again in ${Math.ceil(left / 60000)} minute(s), or ask your administrator to unlock it.`);
    await query('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=$1', [u.id]); // lock expired
    u = { ...u, failed_attempts: 0, locked_until: null };
  }
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) {
    if (guarded) {
      const f = (await query(
        `UPDATE users SET failed_attempts=failed_attempts+1,
                locked_until=CASE WHEN failed_attempts+1>=$2 THEN now()+interval '${LOCK_MINUTES} minutes' END
         WHERE id=$1 RETURNING failed_attempts, locked_until`, [u.id, MAX_ATTEMPTS])).rows[0];
      if (f.locked_until) throw new HttpError(423, `Too many wrong passwords. This account is locked for ${LOCK_MINUTES} minutes, or until an administrator unlocks it.`);
    }
    throw new HttpError(401, 'Invalid username or password');
  }
  if (guarded && u.failed_attempts) await query('UPDATE users SET failed_attempts=0 WHERE id=$1', [u.id]);
  if (u.disabled) throw new HttpError(403, 'This account has been disabled. Please contact your administrator.');
  res.json({ token: sign(u), user: { id: u.id, username: u.username, name: u.name, role: u.role } });
}));

r.get('/auth/me', requireAuth, wrap(async (req, res) => {
  const u = (await query('SELECT id, username, name, email, role FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!u) throw new HttpError(401, 'User no longer exists');
  if (req.user.impersonated_by) u.impersonated_by = req.user.impersonated_by;
  res.json(u);
}));

// ---------- public registration ----------
async function openTournaments() {
  const ts = (await query(
    'SELECT id, name, venue, start_date, description FROM tournaments WHERE registration_open ORDER BY id DESC')).rows;
  for (const t of ts) {
    t.categories = (await query(
      `SELECT c.id, c.name, c.max_registrations,
              (SELECT COUNT(*)::int FROM players p WHERE p.category_id=c.id) AS registered
       FROM categories c WHERE c.tournament_id=$1 ORDER BY c.id`, [t.id])).rows
      .map((c) => ({ ...c, full: c.registered >= c.max_registrations }));
  }
  return ts;
}
r.get('/public/tournaments', wrap(async (req, res) => res.json(await openTournaments())));

// Shared insert: enforces the category cap (row-locked) and duplicate email.
// Category is given by id (categoryId) or by name (categoryName, case-insensitive).
const GENDERS = { male: 'Male', m: 'Male', female: 'Female', f: 'Female', other: 'Other', o: 'Other' };
async function addPlayer(c, t, { name, email, gender, categoryId, categoryName }) {
  name = String(name || '').trim();
  email = String(email || '').trim().toLowerCase();
  gender = GENDERS[String(gender || '').trim().toLowerCase()];
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Name and a valid email are required');
  if (!gender) throw new HttpError(400, 'Gender is required (Male, Female or Other)');
  const cat = categoryId
    ? (await c.query('SELECT * FROM categories WHERE id=$1 AND tournament_id=$2 FOR UPDATE', [categoryId, t.id])).rows[0]
    : (await c.query('SELECT * FROM categories WHERE tournament_id=$1 AND lower(name)=lower($2) FOR UPDATE',
        [t.id, String(categoryName || '').trim()])).rows[0];
  if (!cat) throw new HttpError(400, categoryName ? `Unknown category "${categoryName}"` : 'Invalid category');
  const n = (await c.query('SELECT COUNT(*)::int n FROM players WHERE category_id=$1', [cat.id])).rows[0].n;
  if (n >= cat.max_registrations) throw new HttpError(409, `Registration for "${cat.name}" is full`);
  const dup = await c.query('SELECT 1 FROM players WHERE tournament_id=$1 AND email=$2', [t.id, email]);
  if (dup.rowCount) throw new HttpError(409, 'This email is already registered for this tournament');
  return (await c.query(
    'INSERT INTO players (tournament_id, category_id, name, email, gender) VALUES ($1,$2,$3,$4,$5) RETURNING id, name',
    [t.id, cat.id, name, email, gender])).rows[0];
}

r.post('/public/tournaments/:tid/register', wrap(async (req, res) => {
  const categoryId = posInt(req.body.category_id);
  if (!categoryId) throw new HttpError(400, 'Name, valid email and category are required');
  const player = await tx(async (c) => {
    const t = (await c.query('SELECT * FROM tournaments WHERE id=$1', [req.params.tid])).rows[0];
    if (!t) throw new HttpError(404, 'Tournament not found');
    if (!t.registration_open) throw new HttpError(403, 'Registration is closed for this tournament');
    return addPlayer(c, t, { ...req.body, categoryId });
  });
  res.status(201).json(player);
}));

// ---------- admin: tournaments ----------
r.use('/admin', requireAuth, requireStaff);

// Super admin: every tournament (with its owner). Admin: their own. Scorer: the tournaments of the admin who added them.
r.get('/admin/tournaments', wrap(async (req, res) => {
  const isSuper = req.user.role === 'super_admin';
  const owner = req.user.role === 'scorer' ? req.user.owner_id : req.user.id;
  const rows = (await query(
    `SELECT t.*, (SELECT COUNT(*)::int FROM players p WHERE p.tournament_id=t.id) AS player_count,
            (SELECT COUNT(*)::int FROM teams m WHERE m.tournament_id=t.id) AS team_count,
            a.status AS auction_status, o.name AS owner_name, o.username AS owner_username, o.role AS owner_role
     FROM tournaments t LEFT JOIN auctions a ON a.tournament_id=t.id LEFT JOIN users o ON o.id=t.created_by
     ${isSuper ? '' : 'WHERE t.created_by=$1'} ORDER BY t.id DESC`, isSuper ? [] : [owner])).rows;
  res.json(rows);
}));

r.post('/admin/tournaments', requireManager, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new HttpError(400, 'Tournament name is required');
  const t = await tx(async (c) => {
    const t = (await c.query(
      'INSERT INTO tournaments (name, venue, start_date, description, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [name, req.body.venue || null, req.body.start_date || null, req.body.description || null, req.user.id])).rows[0];
    for (const cn of DEFAULT_CATEGORIES)
      await c.query('INSERT INTO categories (tournament_id, name, max_registrations) VALUES ($1,$2,16)', [t.id, cn]);
    await c.query('INSERT INTO auctions (tournament_id) VALUES ($1)', [t.id]);
    return t;
  });
  res.status(201).json(t);
}));

r.get('/admin/tournaments/:tid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  t.categories = (await query(
    `SELECT c.*, (SELECT COUNT(*)::int FROM players p WHERE p.category_id=c.id) AS registered
     FROM categories c WHERE tournament_id=$1 ORDER BY id`, [t.id])).rows;
  const fxs = (await query('SELECT season, status FROM fixtures WHERE tournament_id=$1 ORDER BY season', [t.id])).rows;
  t.fixture_status = (fxs.find((x) => x.season === t.current_season) || {}).status || null; // status of the current season
  const champs = await require('./routes_fixture').seasonChampions(t.id, t.current_season);
  t.seasons = Array.from({ length: t.current_season }, (_, i) => ({ season: i + 1, status: (fxs.find((x) => x.season === i + 1) || {}).status || null,
    champion: (champs[i] || {}).champion || null, runner_up: (champs[i] || {}).runner_up || null }));
  t.previous_champion = t.current_season > 1 ? champs[t.current_season - 2] : null;
  res.json(t);
}));

r.delete('/admin/tournaments/:tid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  // team logins are removed too, unless the same team also plays in another tournament
  await query('DELETE FROM users WHERE id IN (SELECT user_id FROM teams WHERE tournament_id=$1 AND user_id IS NOT NULL AND user_id NOT IN (SELECT user_id FROM teams WHERE tournament_id<>$1 AND user_id IS NOT NULL))', [t.id]);
  await query('DELETE FROM tournaments WHERE id=$1', [t.id]);
  res.json({ ok: true });
}));

// Admins open/close registration for their own tournaments.
r.patch('/admin/tournaments/:tid/registration', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const open = !!req.body.open;
  const u = (await query('UPDATE tournaments SET registration_open=$1 WHERE id=$2 RETURNING *', [open, t.id])).rows[0];
  res.json(u);
}));

// ---------- categories ----------
r.post('/admin/tournaments/:tid/categories', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const name = String(req.body.name || '').trim();
  const max = Number(req.body.max_registrations);
  if (!name || !Number.isInteger(max) || max < 0) throw new HttpError(400, 'Name and a valid max registrations are required');
  try {
    const c = (await query('INSERT INTO categories (tournament_id, name, max_registrations) VALUES ($1,$2,$3) RETURNING *', [t.id, name, max])).rows[0];
    res.status(201).json(c);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Category already exists');
    throw e;
  }
}));

r.put('/admin/tournaments/:tid/categories/:cid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const max = Number(req.body.max_registrations);
  const name = String(req.body.name || '').trim();
  if (!name || !Number.isInteger(max) || max < 0) throw new HttpError(400, 'Invalid input');
  try {
    const c = (await query('UPDATE categories SET name=$1, max_registrations=$2 WHERE id=$3 AND tournament_id=$4 RETURNING *', [name, max, req.params.cid, t.id])).rows[0];
    if (!c) throw new HttpError(404, 'Category not found');
    res.json(c);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Category name already exists');
    throw e;
  }
}));

r.delete('/admin/tournaments/:tid/categories/:cid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const n = (await query('SELECT COUNT(*)::int n FROM players WHERE category_id=$1', [req.params.cid])).rows[0].n;
  if (n > 0) throw new HttpError(409, 'Cannot delete a category that has registered players');
  await query('DELETE FROM categories WHERE id=$1 AND tournament_id=$2', [req.params.cid, t.id]);
  res.json({ ok: true });
}));

// ---------- players ----------
r.get('/admin/tournaments/:tid/players', wrap(async (req, res) => {
  const t = await loadTournament(req);
  res.json((await query(
    `SELECT p.*, c.name AS category_name, m.name AS team_name FROM players p
     JOIN categories c ON c.id=p.category_id LEFT JOIN teams m ON m.id=p.team_id
     WHERE p.tournament_id=$1 ORDER BY c.id, p.id`, [t.id])).rows);
}));

// Download the current player list as CSV, at any time.
const csvCell = (v) => {
  let x = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; // block spreadsheet formula injection
  return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
};
r.get('/admin/tournaments/:tid/players/export', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const rows = (await query(
    `SELECT p.name, p.email, p.gender, c.name AS category, p.auction_status, m.name AS team, p.sold_price, p.created_at
     FROM players p JOIN categories c ON c.id=p.category_id LEFT JOIN teams m ON m.id=p.team_id
     WHERE p.tournament_id=$1 ORDER BY c.id, p.id`, [t.id])).rows;
  const head = ['Name', 'Email', 'Gender', 'Category', 'Auction Status', 'Team', 'Sold Price', 'Registered At'];
  const lines = [head.join(',')].concat(rows.map((x) =>
    [x.name, x.email, x.gender, x.category, x.auction_status, x.team, x.sold_price, x.created_at.toISOString()].map(csvCell).join(',')));
  const file = `${t.name.replace(/[^\w-]+/g, '_')}_players_${new Date().toISOString().slice(0, 10)}.csv`;
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"` });
  res.send('﻿' + lines.join('\r\n') + '\r\n'); // BOM so Excel reads UTF-8 names correctly
}));

// Super admin: add one player manually (works whether or not registration is open).
r.post('/admin/tournaments/:tid/players', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const categoryId = posInt(req.body.category_id);
  if (!categoryId) throw new HttpError(400, 'Category is required');
  res.status(201).json(await tx((c) => addPlayer(c, t, { ...req.body, categoryId })));
}));

// Super admin: bulk import. Body: { rows: [{ name, email, gender, category }] }. Rows are independent.
r.post('/admin/tournaments/:tid/players/import', requireManager, wrap(async (req, res) => {
  const t = await loadTournament(req);
  const rows = req.body.rows;
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'No rows to import');
  if (rows.length > 2000) throw new HttpError(400, 'Import at most 2000 rows at a time');
  let added = 0;
  const failed = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      await tx((c) => addPlayer(c, t, { ...rows[i], categoryName: rows[i].category }));
      added++;
    } catch (e) {
      if (!e.status) throw e;
      failed.push({ row: i + 1, name: rows[i].name || '', error: e.message });
    }
  }
  res.json({ added, failed });
}));

r.delete('/admin/tournaments/:tid/players/:pid', wrap(async (req, res) => {
  const t = await loadTournament(req);
  const p = (await query('SELECT * FROM players WHERE id=$1 AND tournament_id=$2', [req.params.pid, t.id])).rows[0];
  if (!p) throw new HttpError(404, 'Player not found');
  if (p.auction_status === 'sold') throw new HttpError(409, 'Cannot remove a sold player');
  const a = (await query('SELECT current_player_id FROM auctions WHERE tournament_id=$1', [t.id])).rows[0];
  if (a && a.current_player_id === p.id) throw new HttpError(409, 'Player is currently on the auction block');
  await query('DELETE FROM players WHERE id=$1', [p.id]);
  res.json({ ok: true });
}));

// ---------- teams ----------
async function teamsWithPlayers(tid) {
  const teams = (await query('SELECT m.*, u.username, (u.locked_until > now()) AS locked, EXISTS(SELECT 1 FROM teams x WHERE x.user_id=m.user_id AND x.id<>m.id) AS shared FROM teams m LEFT JOIN users u ON u.id=m.user_id WHERE m.tournament_id=$1 ORDER BY m.id', [tid])).rows;
  const players = (await query(
    `SELECT p.id, p.name, p.team_id, p.sold_price, c.name AS category_name FROM players p
     JOIN categories c ON c.id=p.category_id WHERE p.tournament_id=$1 AND p.team_id IS NOT NULL ORDER BY p.sold_price DESC`, [tid])).rows;
  return teams.map((m) => {
    const ps = players.filter((p) => p.team_id === m.id);
    return { ...m, players: ps, player_count: ps.length };
  });
}

r.get('/admin/tournaments/:tid/teams', wrap(async (req, res) => {
  const t = await loadTournament(req);
  res.json(await teamsWithPlayers(t.id));
}));

// team create / update / delete / reset-password live in routes_teams.js

// admin / scorer account management lives in routes_users.js

module.exports = r;
