CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  name TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tournaments (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  venue TEXT,
  start_date DATE,
  description TEXT,
  registration_open BOOLEAN NOT NULL DEFAULT FALSE,
  team_purse INTEGER NOT NULL DEFAULT 100000,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  max_registrations INTEGER NOT NULL CHECK (max_registrations >= 0),
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS teams (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  max_players INTEGER NOT NULL CHECK (max_players > 0),
  purse_total INTEGER NOT NULL,
  purse_remaining INTEGER NOT NULL,
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS players (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  auction_status TEXT NOT NULL DEFAULT 'pending' CHECK (auction_status IN ('pending','sold','unsold')),
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  sold_price INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, email)
);

ALTER TABLE players ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('Male','Female','Other'));

ALTER TABLE players ADD COLUMN IF NOT EXISTS unsold_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players DROP CONSTRAINT IF EXISTS players_auction_status_check;
ALTER TABLE players ADD CONSTRAINT players_auction_status_check CHECK (auction_status IN ('pending','sold','unsold','out'));

CREATE TABLE IF NOT EXISTS auctions (
  tournament_id INTEGER PRIMARY KEY REFERENCES tournaments(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','active','completed')),
  current_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  current_bid INTEGER,
  current_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bids (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== team logins, game formats and line-ups =====
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('super_admin','admin','scorer','team'));

ALTER TABLE teams ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS game_formats (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  team_size INTEGER NOT NULL DEFAULT 1 CHECK (team_size BETWEEN 1 AND 4),
  entries INTEGER NOT NULL DEFAULT 1 CHECK (entries BETWEEN 1 AND 20),
  gender TEXT NOT NULL DEFAULT 'Any' CHECK (gender IN ('Any','Male','Female','Mixed')),
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS lineup_entries (
  id SERIAL PRIMARY KEY,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  format_id INTEGER NOT NULL REFERENCES game_formats(id) ON DELETE CASCADE,
  entry_no INTEGER NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  UNIQUE (team_id, format_id, player_id)
);

-- ===== fixtures, matches and live scoring =====
CREATE TABLE IF NOT EXISTS fixtures (
  tournament_id INTEGER PRIMARY KEY REFERENCES tournaments(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final')),
  courts INTEGER NOT NULL CHECK (courts BETWEEN 1 AND 30),
  match_minutes INTEGER NOT NULL DEFAULT 20 CHECK (match_minutes BETWEEN 5 AND 180),
  start_at TIMESTAMPTZ NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finalized_at TIMESTAMPTZ,
  champion_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'league' CHECK (stage IN ('league','final')),
  format_id INTEGER NOT NULL REFERENCES game_formats(id) ON DELETE CASCADE,
  entry_no INTEGER NOT NULL DEFAULT 1,
  team_a_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  team_b_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,
  court INTEGER NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','completed')),
  winner_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  games_a INTEGER NOT NULL DEFAULT 0,
  games_b INTEGER NOT NULL DEFAULT 0,
  points_a INTEGER NOT NULL DEFAULT 0,
  points_b INTEGER NOT NULL DEFAULT 0,
  margin INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS matches_tournament_idx ON matches (tournament_id, stage, slot);

CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (match_id, player_id)
);

CREATE TABLE IF NOT EXISTS match_points (
  id SERIAL PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  side CHAR(1) NOT NULL CHECK (side IN ('a','b')),
  UNIQUE (match_id, seq)
);

ALTER TABLE fixtures DROP COLUMN IF EXISTS rest_mode;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS sets INTEGER NOT NULL DEFAULT 1;
-- when the final (top 2 teams) is scheduled to start; NULL = straight after the league
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS final_start_at TIMESTAMPTZ;

-- roles and accounts: self-registered admins, scorers owned by an admin, disabled accounts
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT FALSE;
-- brute-force protection: 3 wrong passwords lock admin/scorer/team accounts for 30 minutes
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uniq ON users (lower(email)) WHERE email IS NOT NULL;

-- seasons: a finished tournament can run another season with the same teams (no auction)
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS current_season INTEGER NOT NULL DEFAULT 1;
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS season INTEGER NOT NULL DEFAULT 1;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS season INTEGER NOT NULL DEFAULT 1;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.key_column_usage WHERE table_name='fixtures' AND constraint_name='fixtures_pkey' AND column_name='season') THEN
    ALTER TABLE fixtures DROP CONSTRAINT fixtures_pkey;
    ALTER TABLE fixtures ADD PRIMARY KEY (tournament_id, season);
  END IF;
END $$;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS points_to INTEGER NOT NULL DEFAULT 21;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS cap_at INTEGER NOT NULL DEFAULT 30;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS interval_at INTEGER NOT NULL DEFAULT 11;

-- teams that gave up on the player currently on the auction block
CREATE TABLE IF NOT EXISTS bid_optouts (
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  PRIMARY KEY (player_id, team_id)
);
