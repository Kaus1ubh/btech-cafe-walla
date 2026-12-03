-- Accounts, sessions, sign-up codes and orders for BTech Cafe Walla.
-- Apply with: npx wrangler d1 execute cafe --local --file worker/schema.sql

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,          -- 10 digits, no +91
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

-- A sign-up waits here until the phone's owner types the code we texted.
CREATE TABLE IF NOT EXISTS signups (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Every text we send or try to send, for rate limits and for checking delivery.
CREATE TABLE IF NOT EXISTS sms_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- 'code' or 'order'
  status TEXT NOT NULL,                -- 'sent', 'logged' (no gateway set) or 'failed'
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sms_log_phone ON sms_log(phone, created_at);

-- Failed log-ins per phone, to slow down password guessing.
CREATE TABLE IF NOT EXISTS login_failures (
  phone TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_failures_phone ON login_failures(phone, at);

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
  sms_status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at);
