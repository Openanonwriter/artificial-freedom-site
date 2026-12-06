CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS magic_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  token TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  license_key TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'alpha',
  status TEXT NOT NULL DEFAULT 'active',
  machine_id TEXT,
  activated_at TEXT,
  expires_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX idx_magic_links_token ON magic_links(token);
CREATE INDEX idx_sessions_token ON sessions(token);
CREATE INDEX idx_licenses_user ON licenses(user_id);
CREATE INDEX idx_licenses_key ON licenses(license_key);

-- Downloads: a package given to one customer by hand. A customer with rows here gets exactly these
-- packages; one without gets the package their license plan maps to (PACKAGE_RULES in wrangler.toml).
CREATE TABLE IF NOT EXISTS package_grants (
  email TEXT NOT NULL COLLATE NOCASE,
  package TEXT NOT NULL,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (email, package)
);

CREATE TABLE IF NOT EXISTS alpha_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  company TEXT,
  message TEXT,
  ip TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX idx_alpha_requests_email ON alpha_requests(email);
