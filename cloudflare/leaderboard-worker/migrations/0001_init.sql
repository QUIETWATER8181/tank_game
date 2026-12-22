PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_submit_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS scores (
  day_key TEXT NOT NULL,
  player_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, player_id),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_scores_day_rank
  ON scores(day_key, score DESC, updated_at ASC, player_id ASC);

CREATE TABLE IF NOT EXISTS daily_settlements (
  day_key TEXT PRIMARY KEY,
  settled_at INTEGER NOT NULL,
  players INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS daily_rewards (
  day_key TEXT NOT NULL,
  player_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  parts INTEGER NOT NULL,
  effect TEXT,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  claimed_at INTEGER,
  PRIMARY KEY (day_key, player_id),
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rewards_unclaimed
  ON daily_rewards(player_id, claimed_at, day_key);
