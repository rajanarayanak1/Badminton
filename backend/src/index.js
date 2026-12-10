require('dotenv').config();
const express = require('express');
const cors = require('cors');
const main = require('./routes_main');
const auction = require('./auction');
const teams = require('./routes_teams');
const fixture = require('./routes_fixture');
const users = require('./routes_users');
const { requireAuth, requireStaff } = require('./auth');

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api', main);
app.use('/api', teams);
app.use('/api', fixture);
app.use('/api', users);
app.use('/api/admin/tournaments/:tid/auction', requireAuth, requireStaff, auction);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  const codes = [err.code, ...(err.errors || []).map((e) => e.code)];
  if (codes.includes('ECONNREFUSED')) {
    console.error('Cannot reach PostgreSQL. Check it is running and DATABASE_URL in backend/.env is correct.');
    return res.status(503).json({ error: 'Database is not reachable. Make sure PostgreSQL is running and DATABASE_URL is correct.' });
  }
  if (err.code === '42P01') {
    return res.status(503).json({ error: 'Database tables are missing. Run "npm run migrate" in the backend folder.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`API listening on :${port}`));
require('./db').query('SELECT 1').then(() => console.log('PostgreSQL connected'))
  .catch(() => console.error('WARNING: cannot connect to PostgreSQL - check it is running and DATABASE_URL in .env'));
