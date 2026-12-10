require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

async function seed(username, pass, role, name) {
  const hash = await bcrypt.hash(pass, 10);
  const r = await pool.query(
    `INSERT INTO users (username, name, password_hash, role) VALUES ($1,$2,$3,$4)
     ON CONFLICT (username) DO NOTHING RETURNING id`, [username, name, hash, role]);
  console.log(r.rowCount ? `Created ${role}: ${username}` : `${role} ${username} already exists`);
}

(async () => {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  console.log('Schema ready');
  await seed(process.env.SUPER_ADMIN_USER || 'superadmin', process.env.SUPER_ADMIN_PASS || 'superadmin123', 'super_admin', 'Super Admin');
  await seed(process.env.ADMIN_USER || 'admin', process.env.ADMIN_PASS || 'admin123', 'admin', 'Admin');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
