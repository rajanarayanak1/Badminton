const jwt = require('jsonwebtoken');
const { query } = require('./db');
const SECRET = process.env.JWT_SECRET || 'dev-secret';

// Roles
//   super_admin - sees and manages every tournament and every account
//   admin       - registers (or is added by the super admin), creates and fully manages their OWN tournaments,
//                 and manages their own scorers
//   scorer      - belongs to the admin/super admin who created the account; read-only everywhere except live scoring
//                 (start match, add points, undo) in that owner's tournaments
//   team        - team owner, /team portal only
const MANAGERS = ['super_admin', 'admin'];
const STAFF = ['super_admin', 'admin', 'scorer'];

const sign = (u) => jwt.sign({ id: u.id, role: u.role, username: u.username }, SECRET, { expiresIn: '12h' });

// Token for a super admin who is viewing an admin's account: short-lived, remembers who is behind it.
const signImpersonation = (u, superId) => jwt.sign({ id: u.id, role: u.role, username: u.username, imp: superId }, SECRET, { expiresIn: '2h' });

// Verifies the token AND re-reads the account, so disabled / deleted accounts (and scorers whose owner is disabled)
// lose access immediately instead of when the token expires.
async function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  let payload;
  try { payload = jwt.verify(h.replace(/^Bearer /, ''), SECRET); } catch { return res.status(401).json({ error: 'Not authenticated' }); }
  try {
    const u = (await query(
      `SELECT u.id, u.username, u.name, u.role, u.disabled, u.created_by, o.disabled AS owner_disabled
       FROM users u LEFT JOIN users o ON o.id=u.created_by AND u.role='scorer' WHERE u.id=$1`, [payload.id])).rows[0];
    if (!u) return res.status(401).json({ error: 'Not authenticated' });
    if (u.disabled || (u.role === 'scorer' && u.owner_disabled)) return res.status(401).json({ error: 'This account is disabled' });
    req.user = { id: u.id, role: u.role, username: u.username, name: u.name, owner_id: u.role === 'scorer' ? u.created_by : null };
    if (payload.imp) { // the super admin behind this session must still exist and be active
      const s = (await query("SELECT id FROM users WHERE id=$1 AND role='super_admin' AND NOT disabled", [payload.imp])).rows[0];
      if (!s || u.role !== 'admin') return res.status(401).json({ error: 'Not authenticated' });
      req.user.impersonated_by = s.id;
    }
    next();
  } catch (e) { next(e); }
}

const deny = (res, msg) => res.status(403).json({ error: msg });
const requireSuper = (req, res, next) => (req.user.role === 'super_admin' ? next() : deny(res, 'Super admin only'));
const requireManager = (req, res, next) => (MANAGERS.includes(req.user.role) ? next() : deny(res, 'Admins only'));
const requireScoring = (req, res, next) => (STAFF.includes(req.user.role) ? next() : deny(res, 'Not allowed'));

// Scorers may only start / score / undo matches; every other write is refused no matter which route it is.
const SCORER_WRITE = /^\/api\/admin\/tournaments\/\d+\/matches\/\d+\/(start|point|undo)$/;
function requireStaff(req, res, next) {
  if (!STAFF.includes(req.user.role)) return deny(res, 'Not allowed for team accounts');
  if (req.user.role === 'scorer') {
    const read = req.method === 'GET' || req.method === 'HEAD';
    const scoring = req.method === 'POST' && SCORER_WRITE.test(req.originalUrl.split('?')[0]);
    if (!read && !scoring) return deny(res, 'Scorers can only start matches and enter scores');
  }
  next();
}
const requireTeam = (req, res, next) => (req.user.role === 'team' ? next() : deny(res, 'Team accounts only'));

module.exports = { sign, signImpersonation, requireAuth, requireSuper, requireManager, requireScoring, requireStaff, requireTeam, MANAGERS, STAFF };
