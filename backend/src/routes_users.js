const express = require('express');
const bcrypt = require('bcryptjs');
const { query, tx } = require('./db');
const { sign, signImpersonation, requireAuth, requireSuper, requireManager } = require('./auth');
const { HttpError, wrap } = require('./util');

const r = express.Router();
const USER_RE = /^[A-Za-z0-9._-]{3,30}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLS = 'id, username, name, email, role, disabled, created_at, (locked_until > now()) AS locked';

function clean(b, { needPassword }) {
  const name = String(b.name || '').trim(), username = String(b.username || '').trim();
  const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
  if (!name) throw new HttpError(400, 'Name is required');
  if (!USER_RE.test(username)) throw new HttpError(400, 'Username must be 3–30 characters: letters, numbers, dot, dash or underscore');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  if ((needPassword || password) && password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  return { name, username, email, password };
}
async function ensureFree(c, { username, email }, exceptId = 0) {
  const u = (await c.query('SELECT 1 FROM users WHERE username=$1 AND id<>$2', [username, exceptId])).rows[0];
  if (u) throw new HttpError(409, 'That username is already taken');
  const e = (await c.query('SELECT 1 FROM users WHERE lower(email)=$1 AND id<>$2', [email, exceptId])).rows[0];
  if (e) throw new HttpError(409, 'An account with that email already exists');
}
async function createUser(c, role, f, createdBy) {
  await ensureFree(c, f);
  return (await c.query(
    `INSERT INTO users (username, name, email, password_hash, role, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLS}`,
    [f.username, f.name, f.email, await bcrypt.hash(f.password, 10), role, createdBy])).rows[0];
}

// ---------- public admin sign-up (home page) ----------
const hits = new Map(); // ip -> timestamps; keeps bots from mass-creating accounts
r.post('/public/admin-signup', wrap(async (req, res) => {
  const now = Date.now(), recent = (hits.get(req.ip) || []).filter((t) => now - t < 3600e3);
  if (recent.length >= 10) throw new HttpError(429, 'Too many sign-ups from this network. Please try again later.');
  hits.set(req.ip, [...recent, now]);
  const f = clean(req.body || {}, { needPassword: true });
  const u = await tx((c) => createUser(c, 'admin', f, null)); // created_by NULL = self-registered
  res.status(201).json({ token: sign(u), user: { id: u.id, username: u.username, name: u.name, role: u.role } });
}));

// ---------- admins (super admin only) ----------
// Self-registered admins and admins added here are the same kind of account.
r.get('/admin/admins', requireSuper, wrap(async (req, res) => res.json((await query(
  `SELECT u.id, u.username, u.name, u.email, u.disabled, u.created_at, (u.locked_until > now()) AS locked,
          CASE WHEN u.created_by IS NULL THEN 'self' ELSE 'super' END AS source,
          (SELECT COUNT(*)::int FROM tournaments t WHERE t.created_by=u.id) AS tournament_count,
          (SELECT COUNT(*)::int FROM users s WHERE s.created_by=u.id AND s.role='scorer') AS scorer_count
   FROM users u WHERE u.role='admin' ORDER BY u.id`)).rows)));

r.post('/admin/admins', requireSuper, wrap(async (req, res) => {
  const f = clean(req.body || {}, { needPassword: true });
  res.status(201).json(await tx((c) => createUser(c, 'admin', f, req.user.id)));
}));

async function target(c, id, roles, req) {
  const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id])).rows[0];
  if (!u || !roles.includes(u.role)) throw new HttpError(404, 'Account not found');
  // everyone (super admin included) manages only the scorers they added themselves
  if (u.role === 'scorer' && u.created_by !== req.user.id) throw new HttpError(404, 'Account not found');
  return u;
}
async function update(req, res, roles) {
  const b = req.body || {};
  const out = await tx(async (c) => {
    const u = await target(c, req.params.id, roles, req);
    const f = {
      name: b.name !== undefined ? b.name : u.name, username: b.username !== undefined ? b.username : u.username,
      email: b.email !== undefined ? b.email : u.email, password: b.password || '',
    };
    const v = clean(f, { needPassword: false });
    await ensureFree(c, v, u.id);
    const sets = ['name=$1', 'username=$2', 'email=$3'], vals = [v.name, v.username, v.email];
    if (v.password) { vals.push(await bcrypt.hash(v.password, 10)); sets.push(`password_hash=$${vals.length}`, 'failed_attempts=0', 'locked_until=NULL'); }
    if (b.disabled !== undefined) { vals.push(!!b.disabled); sets.push(`disabled=$${vals.length}`); }
    vals.push(u.id);
    return (await c.query(`UPDATE users SET ${sets.join(', ')} WHERE id=$${vals.length} RETURNING ${COLS}`, vals)).rows[0];
  });
  res.json(out);
}
// Super admin opens an admin's account from the Admins page; "Exit" returns to the super admin's own session.
r.post('/admin/admins/:id/impersonate', requireSuper, wrap(async (req, res) => {
  const u = (await query("SELECT id, username, name, email, role, disabled FROM users WHERE id=$1 AND role='admin'", [req.params.id])).rows[0];
  if (!u) throw new HttpError(404, 'Account not found');
  if (u.disabled) throw new HttpError(409, 'This admin is disabled. Enable the account first.');
  res.json({ token: signImpersonation(u, req.user.id), user: { id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, impersonated_by: req.user.id } });
}));
r.post('/auth/exit-impersonation', requireAuth, wrap(async (req, res) => {
  if (!req.user.impersonated_by) throw new HttpError(400, 'You are not viewing another account');
  const s = (await query('SELECT id, username, name, email, role FROM users WHERE id=$1', [req.user.impersonated_by])).rows[0];
  res.json({ token: sign(s), user: s });
}));
const unlock = (roles) => wrap(async (req, res) => {
  await tx(async (c) => { const u = await target(c, req.params.id, roles, req); await c.query('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=$1', [u.id]); });
  res.json({ ok: true });
});
r.post('/admin/admins/:id/unlock', requireSuper, unlock(['admin']));
r.post('/admin/scorers/:id/unlock', requireManager, unlock(['scorer']));
r.put('/admin/admins/:id', requireSuper, wrap((req, res) => update(req, res, ['admin'])));
r.delete('/admin/admins/:id', requireSuper, wrap(async (req, res) => {
  await tx(async (c) => {
    const u = await target(c, req.params.id, ['admin'], req);
    const n = (await c.query('SELECT COUNT(*)::int n FROM tournaments WHERE created_by=$1', [u.id])).rows[0].n;
    if (n) throw new HttpError(409, `This admin still owns ${n} tournament${n > 1 ? 's' : ''}. Disable the account instead, or remove the tournament${n > 1 ? 's' : ''} first.`);
    await c.query("DELETE FROM users WHERE created_by=$1 AND role='scorer'", [u.id]);
    await c.query('DELETE FROM users WHERE id=$1', [u.id]);
  });
  res.json({ ok: true });
}));

// ---------- scorers (admins manage their own; the super admin manages all) ----------
r.get('/admin/scorers', requireManager, wrap(async (req, res) => {
  res.json((await query(
    `SELECT s.id, s.username, s.name, s.email, s.disabled, s.created_at, (s.locked_until > now()) AS locked, s.created_by AS owner_id, o.name AS owner_name, o.username AS owner_username,
            (SELECT COUNT(*)::int FROM tournaments t WHERE t.created_by=s.created_by) AS tournament_count
     FROM users s LEFT JOIN users o ON o.id=s.created_by WHERE s.role='scorer' AND s.created_by=$1 ORDER BY s.id`, [req.user.id])).rows);
}));
r.post('/admin/scorers', requireManager, wrap(async (req, res) => {
  const f = clean(req.body || {}, { needPassword: true });
  res.status(201).json(await tx((c) => createUser(c, 'scorer', f, req.user.id)));
}));
r.put('/admin/scorers/:id', requireManager, wrap((req, res) => update(req, res, ['scorer'])));
r.delete('/admin/scorers/:id', requireManager, wrap(async (req, res) => {
  await tx(async (c) => { const u = await target(c, req.params.id, ['scorer'], req); await c.query('DELETE FROM users WHERE id=$1', [u.id]); });
  res.json({ ok: true });
}));

// ---------- own profile + password (every signed-in role) ----------
async function profileOf(id) {
  const u = (await query(
    `SELECT u.id, u.username, u.name, u.email, u.role, u.created_at, o.name AS owner_name,
            m.name AS team_name, m.email AS team_email, t.name AS tournament_name
     FROM users u LEFT JOIN users o ON o.id=u.created_by AND u.role='scorer'
     LEFT JOIN teams m ON m.user_id=u.id LEFT JOIN tournaments t ON t.id=m.tournament_id WHERE u.id=$1`, [id])).rows[0];
  if (!u) throw new HttpError(401, 'User no longer exists');
  if (u.role === 'team') u.email = u.team_email; // a team's contact email lives on the team
  delete u.team_email;
  return u;
}
r.get('/auth/profile', requireAuth, wrap(async (req, res) => res.json(await profileOf(req.user.id))));
r.put('/auth/profile', requireAuth, wrap(async (req, res) => {
  if (req.user.impersonated_by) throw new HttpError(403, 'Profile changes are not available while viewing this account as super admin');
  const b = req.body || {}, me = req.user;
  const email = String(b.email === undefined ? '' : b.email).trim().toLowerCase();
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  if (me.role === 'team') {
    // team name and username are set by the organiser; the team can update its contact email
    if (!email) throw new HttpError(400, 'A contact email is required');
    await query('UPDATE teams SET email=$1 WHERE user_id=$2', [email, me.id]);
  } else {
    const name = String(b.name || '').trim();
    if (!name) throw new HttpError(400, 'Name is required');
    if (name.length > 80) throw new HttpError(400, 'Name is too long');
    await tx(async (c) => {
      if (email) await ensureFree(c, { username: me.username, email }, me.id);
      await c.query('UPDATE users SET name=$1, email=$2 WHERE id=$3', [name, email || null, me.id]);
    });
  }
  res.json(await profileOf(me.id));
}));
r.post('/auth/change-password', requireAuth, wrap(async (req, res) => {
  if (req.user.impersonated_by) throw new HttpError(403, 'Passwords cannot be changed while viewing this account as super admin');
  const { current, password } = req.body || {};
  const u = (await query('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!u || !(await bcrypt.compare(String(current || ''), u.password_hash))) throw new HttpError(403, 'Current password is incorrect');
  const pw = String(password || '');
  if (pw.length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
  if (pw.length > 128) throw new HttpError(400, 'New password is too long');
  if (pw === String(current)) throw new HttpError(400, 'New password must be different from the current one');
  await query('UPDATE users SET password_hash=$1, failed_attempts=0, locked_until=NULL WHERE id=$2', [await bcrypt.hash(pw, 10), req.user.id]);
  res.json({ ok: true });
}));

module.exports = r;
