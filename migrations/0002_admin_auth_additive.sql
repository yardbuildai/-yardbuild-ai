-- YARD BUILD AI — additive admin authentication schema
-- TEST branch only. Safe alongside the existing legacy tables:
-- users, sessions and audit_log are intentionally NOT altered.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admin_allowlist (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  role TEXT NOT NULL DEFAULT 'super_admin'
    CHECK (role IN ('super_admin','admin','support','content_manager')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','revoked')),
  invited_at TEXT NOT NULL DEFAULT (datetime('now')),
  activated_at TEXT,
  created_by TEXT
);

INSERT OR IGNORE INTO admin_allowlist(email, role, status)
VALUES ('t35794562262@gmail.com', 'super_admin', 'pending');

CREATE TABLE IF NOT EXISTS admin_auth_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  purpose TEXT NOT NULL DEFAULT 'admin_login'
    CHECK (purpose = 'admin_login'),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_challenges_email_created
  ON admin_auth_challenges(email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_challenges_expiry
  ON admin_auth_challenges(expires_at);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL
    CHECK (role IN ('super_admin','admin','support','content_manager')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry
  ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS admin_audit_events (
  id TEXT PRIMARY KEY,
  actor_email TEXT COLLATE NOCASE,
  actor_role TEXT,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'success'
    CHECK (outcome IN ('success','denied','error')),
  ip_hash TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON admin_audit_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
  ON admin_audit_events(actor_email, created_at DESC);
