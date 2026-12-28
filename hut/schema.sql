-- the id is a hash of the entry, so sending the same one twice signs once
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  name TEXT NOT NULL,
  sender TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL,
  mailed INTEGER NOT NULL DEFAULT 0,
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS entries_at ON entries (at);
