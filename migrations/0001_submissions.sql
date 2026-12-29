CREATE TABLE submissions (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'new', -- new, listed, rejected
  restaurant TEXT NOT NULL, address TEXT NOT NULL, website TEXT NOT NULL,
  person TEXT NOT NULL, role TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
  suppliers TEXT NOT NULL
);
CREATE INDEX submissions_created ON submissions (created_at);
