# Deployment guide — hosting Smashverse for free

Smashverse is three things that must all be reachable from the internet:

| Part | What it is | Where it lives in the repo |
|---|---|---|
| **Frontend** | React + Vite single-page app, built to static files | `frontend/` → `frontend/dist` |
| **API** | Node 22 + Express, JWT login, **server-sent events** for the live auction | `backend/` |
| **Database** | PostgreSQL | schema in `backend/src/schema.sql` (`npm run migrate`) |

Two properties of the app decide where it can be hosted:

1. **The frontend calls a relative `/api`** (see `frontend/src/api.js`). Hosting the API and the frontend on the **same origin** is the simplest setup and needs no frontend change.
2. **Live bidding uses long-lived connections** (`/api/.../auction/stream`, heartbeat every 10 s). You need a normal always-on Node process. **Serverless platforms (Vercel / Netlify / Cloudflare Workers functions) are not suitable for the API.**

> Free-tier limits change often. The numbers below were accurate when this guide was written — always check the provider's current pricing page before relying on them.

---

## 1. Choose an option

| | **A. Render + Neon** (recommended to start) | **B. Own machine / free VM** |
|---|---|---|
| Cost | Free | Free (hardware you own, or Oracle "Always Free") |
| Effort | ~20 minutes, no servers to manage | ~1 hour, you maintain it |
| URL | `https://<name>.onrender.com` (HTTPS included) | Your domain or a `trycloudflare.com` / `cfargotunnel` URL |
| Cold starts | **Yes** — sleeps after ~15 min idle, 30–60 s to wake | **No** |
| Best for | Demos, small tournaments, trying it out | Tournament day, always-on use |
| Real-time bidding | Works while awake (app auto-reconnects after a wake-up) | Works |

You can start with A and move to B later — the app and database are the same.

---

## 2. Before you deploy (applies to every option)

### 2.1 Put the project in a Git repository
```bash
git init
git add .
git commit -m "Smashverse"
# create an empty repo on GitHub, then:
git remote add origin https://github.com/<you>/smashverse.git
git push -u origin main
```
Make sure `backend/.env` and `node_modules/` are **not** committed (add them to `.gitignore`).

### 2.2 Environment variables the API reads

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | **Yes** | `postgres://user:pass@host:5432/dbname` (hosted DBs usually need `?sslmode=require`) |
| `JWT_SECRET` | **Yes in production** | Long random string. If missing the app falls back to `dev-secret`, which anyone can guess. |
| `SUPER_ADMIN_USER` / `SUPER_ADMIN_PASS` | **Yes** | Seeded on first `migrate`. Defaults are `superadmin` / `superadmin123` — **change them**. |
| `ADMIN_USER` / `ADMIN_PASS` | Yes | Seeded admin. Defaults `admin` / `admin123` — **change them**. |
| `PORT` | Set by the host | Render/Fly/etc. inject it. Locally 4000. |
| `NODE_ENV` | Recommended | `production` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Only needed to e-mail team logins. Without them nothing is sent and the generated password is shown on screen. Free SMTP: a Gmail *app password* or Brevo's free plan. |

Generate a secret:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 2.3 Three small code changes (needed once)

These make the app deployable as a **single service**. None of them changes behaviour locally.

**(a) Serve the built frontend from the API** — `backend/src/index.js`

Add near the top: `const path = require('path');` and, **after** the `app.use('/api', …)` lines but **before** the 404 handler, replace the JSON 404 so it only applies to `/api`:

```js
const dist = path.join(__dirname, '../../frontend/dist');
app.use(express.static(dist));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html'))); // SPA routes like /tournaments/3
```
(Remove the old `app.use((req, res) => res.status(404)…)` line.)

**(b) Allow SSL to the hosted database** — `backend/src/db.js`
```js
const url = process.env.DATABASE_URL || '';
const local = /localhost|127\.0\.0\.1/.test(url);
const pool = new Pool({
  connectionString: url,
  ssl: local || process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
});
```

**(c) Refuse to run with the default secret in production** — `backend/src/auth.js`
```js
const SECRET = process.env.JWT_SECRET || 'dev-secret';
if (process.env.NODE_ENV === 'production' && SECRET === 'dev-secret') {
  console.error('JWT_SECRET must be set in production'); process.exit(1);
}
```

### 2.4 Test it locally like production
```bash
cd frontend && npm install && npm run build && cd ..
cd backend && npm install && npm run migrate
NODE_ENV=production JWT_SECRET=test PORT=4000 node src/index.js
# open http://localhost:4000 — the app loads, /tournaments/1 works on refresh, login works
```
(PowerShell: `$env:NODE_ENV='production'; $env:JWT_SECRET='test'; node src/index.js`.)

---

## 3. Option A — Render (app) + Neon (database)

### 3.1 Create the free database on Neon
1. Sign up at <https://neon.tech> (no card needed at the time of writing).
2. **Create project** → pick a region near your users.
3. Copy the **connection string** (looks like `postgresql://user:pass@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require`). This is your `DATABASE_URL`.

*(Alternative: Supabase free Postgres — same idea; it pauses a project after about a week of inactivity. Avoid Render's own free Postgres: it is deleted after a short trial period.)*

### 3.2 Deploy on Render
1. Sign up at <https://render.com> with GitHub.
2. **New → Web Service** → select your repository.
3. Settings:

| Field | Value |
|---|---|
| Runtime | Node |
| Region | Same area as the Neon database |
| Build Command | `cd frontend && npm install && npm run build && cd ../backend && npm install` |
| Start Command | `cd backend && npm run migrate && npm start` |
| Instance type | **Free** |

4. **Environment** → add: `DATABASE_URL`, `JWT_SECRET`, `SUPER_ADMIN_PASS`, `ADMIN_PASS`, `NODE_ENV=production` (and optional `SUPER_ADMIN_USER`, `ADMIN_USER`, `SMTP_*`).
5. **Create Web Service**. The first build takes a few minutes. `npm run migrate` creates all tables and seeds the two accounts on every start; it is safe to re-run.
6. Open `https://<your-service>.onrender.com`, sign in as the super admin.

Optional `render.yaml` in the repo root (so Render can set it up from the file):
```yaml
services:
  - type: web
    name: smashverse
    runtime: node
    plan: free
    buildCommand: cd frontend && npm install && npm run build && cd ../backend && npm install
    startCommand: cd backend && npm run migrate && npm start
    envVars:
      - { key: NODE_ENV, value: production }
      - { key: DATABASE_URL, sync: false }
      - { key: JWT_SECRET, generateValue: true }
      - { key: SUPER_ADMIN_PASS, sync: false }
      - { key: ADMIN_PASS, sync: false }
```

### 3.3 Cold starts and how to live with them
- A free Render service **sleeps after about 15 minutes without requests**; the next visit takes 30–60 s. Open streams drop while it sleeps — the app reconnects by itself.
- **Before a tournament**, open the site a few minutes early.
- To keep it awake during an event, add a free uptime monitor (e.g. UptimeRobot) that requests `https://<your-service>.onrender.com/api/health` every 5 minutes. (Add a trivial `app.get('/api/health', (q, s) => s.json({ ok: true }))` route, or monitor the home page URL.) Free instance hours are limited per month, so don't leave a pinger running forever if you don't need it.
- Neon's free database also **suspends when idle** and resumes on the first query (about a second). That is normal.

### 3.4 Deploying updates
Push to GitHub — Render rebuilds automatically. Database changes made in `schema.sql` are applied by `npm run migrate` on the next start.

---

## 4. Option B — always-on, still free

### B1. Your own PC / laptop / Raspberry Pi + Cloudflare Tunnel (no router changes, free HTTPS)
1. Install **Node 22**, **PostgreSQL 15+**, **Git**.
2. Create the database and a user:
   ```sql
   CREATE DATABASE badminton;
   CREATE USER smash WITH PASSWORD 'choose-a-password';
   GRANT ALL ON DATABASE badminton TO smash;   -- on PG15+ also: \c badminton; GRANT ALL ON SCHEMA public TO smash;
   ```
3. Create `backend/.env`:
   ```
   PORT=4000
   NODE_ENV=production
   DATABASE_URL=postgres://smash:choose-a-password@localhost:5432/badminton
   JWT_SECRET=<long random string>
   SUPER_ADMIN_PASS=<strong>
   ADMIN_PASS=<strong>
   ```
4. Build and start:
   ```bash
   cd frontend && npm install && npm run build && cd ../backend
   npm install && npm run migrate
   npm install -g pm2 && pm2 start src/index.js --name smashverse && pm2 save
   ```
   (`pm2 startup` makes it start on boot.)
5. Expose it with a **Cloudflare Tunnel** (free; needs a Cloudflare account):
   - Quick, throw-away URL: `cloudflared tunnel --url http://localhost:4000` → prints an `https://….trycloudflare.com` address (changes every run).
   - Permanent URL on your own domain: create a named tunnel in the Cloudflare Zero Trust dashboard and route `smash.yourdomain.com` → `http://localhost:4000`.
6. Keep the machine awake and plugged in; disable sleep.

### B2. Oracle Cloud "Always Free" VM (a real always-on server)
1. Create an account at <https://www.oracle.com/cloud/free/> (a card is required for identity verification; the Always Free resources are not charged). Create an **Ampere A1** (ARM) or **AMD micro** Ubuntu VM and open ports 80/443 in the VCN security list.
2. SSH in, install Node 22, PostgreSQL and Caddy:
   ```bash
   sudo apt update && sudo apt install -y postgresql caddy git
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
   ```
3. Repeat steps 2–4 of B1 (database, `.env`, build, pm2).
4. Caddy gives automatic HTTPS — `/etc/caddy/Caddyfile`:
   ```
   smash.yourdomain.com {
     reverse_proxy localhost:4000
   }
   ```
   `sudo systemctl reload caddy`. (Point the domain's DNS A record at the VM's public IP; free subdomains from DuckDNS/FreeDNS work too.)
   SSE needs no special configuration with Caddy; if you use nginx instead, add `proxy_buffering off; proxy_read_timeout 1h;` for `/api/`.

---

## 5. Moving your existing local data to the hosted database
If you already created tournaments locally and want them online:
```bash
# 1. dump the local database (PowerShell/bash)
pg_dump --no-owner --no-privileges -Fc -d badminton -U postgres -f smash.dump
# 2. restore into the hosted one (use the connection string from Neon / your server)
pg_restore --no-owner --no-privileges -d "postgresql://user:pass@host/neondb?sslmode=require" smash.dump
```
Do this **instead of** (or before) the first `migrate`. Passwords are stored as bcrypt hashes and travel with the dump, so the same logins keep working (the seeded super admin/admin are only created when missing).

---

## 6. After deploying — checklist
- [ ] Sign in as super admin and **change the default passwords** (or never use them: set `SUPER_ADMIN_PASS`/`ADMIN_PASS` before the first start).
- [ ] `JWT_SECRET` is a long random value (not `dev-secret`).
- [ ] Create a test tournament, a team with a login, start the auction, open the team's page in a second browser/incognito window and bid — the organiser's screen must update within a second or two.
- [ ] Open a deep link (e.g. `/tournaments/1`) in a new tab to confirm page refreshes work.
- [ ] (Optional) configure `SMTP_*` and create a team to confirm the credentials e-mail arrives.
- [ ] Schedule backups: Neon keeps short-term history on the free plan; for anything important also run `pg_dump` yourself before each tournament.
- [ ] Share the URL; add it to your phone's home screen (the app is mobile-friendly).

---

## 7. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Blank page, or refreshing `/tournaments/3` shows "Not found" | The SPA fallback (change 2.3 a) is missing, or `frontend/dist` wasn't built — check the build command ran `npm run build`. |
| `no pg_hba.conf entry … no encryption` / `SSL required` | Add the SSL option (change 2.3 b) and use `?sslmode=require` in `DATABASE_URL`. |
| `Database tables are missing` | `npm run migrate` did not run — keep it in the start command. |
| Login works but you are logged out immediately / after a restart | `JWT_SECRET` changes between restarts (not set, or set differently per instance). Set one fixed value. |
| First page load takes ~1 minute (Render) | The free service was asleep — see 3.3. |
| Live auction stops updating | The service restarted/slept; the page reconnects by itself within a few seconds. If you use a proxy other than Caddy/Cloudflare/Render, disable response buffering for `/api/`. |
| Team e-mails are not sent | `SMTP_*` not set — expected; the password is shown on screen instead. |
| Build fails on Render with a Node version error | Add an `engines` field (`"node": ">=22"`) to `backend/package.json`, or set the `NODE_VERSION` environment variable to `22`. |

---

## 8. Quick comparison of other free options (for reference)

| Service | Fit for this app |
|---|---|
| **Render** web service | Good (Option A). Sleeps when idle. |
| **Neon / Supabase** Postgres | Good free databases (SSL required). |
| **Koyeb**, **Fly.io**, **Railway** | Can run the same Docker/Node service; free allowances and sign-up requirements (card, trial credit) change often — check before choosing. |
| **Oracle Always Free VM** | Best truly-free always-on option (Option B2). |
| **Cloudflare Tunnel + own PC** | Free, instant, great for an event (Option B1). |
| **Vercel / Netlify / Cloudflare Pages** | Fine for static frontends only — **not** for the API (serverless time limits break live bidding). |
| **GitHub Pages** | Static only — cannot run the API. |
