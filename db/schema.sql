BEGIN;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  salt BYTEA NOT NULL,
  hash BYTEA NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL
);
-- Existing anonymous histories have a SHA-256 workspace ID until claimed.
CREATE TABLE IF NOT EXISTS audits (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  started_at BIGINT NOT NULL,
  payload JSONB NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (owner, id)
);
CREATE INDEX IF NOT EXISTS by_date ON audits(owner, started_at DESC);
CREATE TABLE IF NOT EXISTS imports (
  name TEXT PRIMARY KEY,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMIT;
