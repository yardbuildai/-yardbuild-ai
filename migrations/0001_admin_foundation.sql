-- YARD BUILD AI — initial D1 schema foundation
-- Apply only to the TEST D1 database after its binding and backup are verified.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','deleted')),
  email_verified_at TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en','el','ru','de','ro')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_allowlist (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  role TEXT NOT NULL DEFAULT 'super_admin' CHECK (role IN ('super_admin','admin','support','content_manager')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  invited_at TEXT NOT NULL DEFAULT (datetime('now')),
  activated_at TEXT,
  created_by TEXT
);

-- Bootstrap invitation only. This does NOT create a login or bypass email verification.
INSERT OR IGNORE INTO admin_allowlist(email, role, status)
VALUES ('t35794562262@gmail.com', 'super_admin', 'pending');

CREATE TABLE IF NOT EXISTS auth_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  purpose TEXT NOT NULL CHECK (purpose IN ('admin_login','user_login','email_verify','password_reset')),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_email_created
  ON auth_challenges(email, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT,
  admin_email TEXT COLLATE NOCASE,
  role TEXT CHECK (role IS NULL OR role IN ('super_admin','admin','support','content_manager','customer')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (user_id IS NOT NULL OR admin_email IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  guest_email TEXT,
  guest_name TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_review','waiting_customer','quoted','scheduled','completed','closed','spam')),
  source TEXT NOT NULL DEFAULT 'website' CHECK (source IN ('website','ai_consultant','phone','social','other')),
  language TEXT NOT NULL DEFAULT 'en',
  subject TEXT,
  summary TEXT,
  assigned_to TEXT COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_enquiries_status_created ON enquiries(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_user ON enquiries(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  enquiry_id TEXT,
  guest_session_id TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','converted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (enquiry_id) REFERENCES enquiries(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  enquiry_id TEXT,
  conversation_id TEXT,
  r2_key TEXT NOT NULL UNIQUE,
  original_name TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  scan_status TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clean','blocked','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (enquiry_id) REFERENCES enquiries(id) ON DELETE SET NULL,
  FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_email TEXT COLLATE NOCASE,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  outcome TEXT NOT NULL DEFAULT 'success' CHECK (outcome IN ('success','denied','error')),
  ip_hash TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_email, created_at DESC);
