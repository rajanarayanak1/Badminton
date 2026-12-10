const { query } = require('./db');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Loads tournament :tid and checks the admin may manage it.
async function loadTournament(req, client) {
  const q = client ? client.query.bind(client) : query;
  const r = await q('SELECT * FROM tournaments WHERE id=$1', [req.params.tid]);
  const t = r.rows[0];
  if (!t) throw new HttpError(404, 'Tournament not found');
  const owner = req.user.role === 'scorer' ? req.user.owner_id : req.user.id; // a scorer works inside their owner's tournaments
  if (req.user.role !== 'super_admin' && t.created_by !== owner) throw new HttpError(403, 'Not your tournament');
  return t;
}
const posInt = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

module.exports = { HttpError, wrap, loadTournament, posInt };
