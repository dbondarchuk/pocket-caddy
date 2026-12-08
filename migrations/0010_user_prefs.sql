CREATE TABLE IF NOT EXISTS user_prefs (
  user_sub TEXT PRIMARY KEY,
  locale TEXT NOT NULL DEFAULT 'en',
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
