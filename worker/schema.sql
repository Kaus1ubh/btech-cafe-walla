-- Accounts, sessions, sign-up codes and orders for BTech Cafe Walla.
-- Apply with: npm run db:local (or db:remote). Safe to run again: it only creates what's missing.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,          -- lower case
  name TEXT NOT NULL,
  pass_salt TEXT NOT NULL,             -- hex
  pass_hash TEXT NOT NULL,             -- hex, PBKDF2-SHA256
  created_at INTEGER NOT NULL
);

-- Only a hash of the cookie value is stored, so a leaked table can't be used to log in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- A sign-up waits here until the inbox's owner types the code we emailed.
CREATE TABLE IF NOT EXISTS signups (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Every email we send or try to send, for rate limits and for checking delivery.
CREATE TABLE IF NOT EXISTS mail_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- 'code' or 'order'
  status TEXT NOT NULL,                -- 'sent', 'logged' (no key set) or 'failed'
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mail_log_email ON mail_log(email, created_at);

-- Failed log-ins per address, to slow down password guessing.
CREATE TABLE IF NOT EXISTS login_failures (
  email TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_failures_email ON login_failures(email, at);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  lines TEXT NOT NULL,                 -- JSON: [{id, name, qty, price}]
  total INTEGER NOT NULL,              -- whole rupees, worked out on the server
  mode TEXT NOT NULL,                  -- 'pickup' or 'classroom'
  time TEXT NOT NULL,                  -- HH:MM
  classroom TEXT,                      -- classroom id from cafe-data.js
  seat TEXT,                           -- e.g. 'C4'
  notes TEXT,
  mail_status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at);
