-- YARD BUILD AI — expert registry
-- TEST branch only. Additive migration; does not alter customer or admin authentication.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS experts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  specializations_json TEXT NOT NULL DEFAULT '[]',
  qualification TEXT,
  experience_years INTEGER CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 80),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'invited', 'active', 'suspended', 'archived')),
  internal_notes TEXT,
  created_by TEXT COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  invited_at TEXT,
  activated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_experts_status_name
  ON experts(status, full_name COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_experts_created
  ON experts(created_at DESC);

CREATE TABLE IF NOT EXISTS expert_audit_events (
  id TEXT PRIMARY KEY,
  expert_id TEXT,
  actor_email TEXT COLLATE NOCASE,
  actor_role TEXT,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'success'
    CHECK (outcome IN ('success', 'denied', 'error')),
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (expert_id) REFERENCES experts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_expert_audit_created
  ON expert_audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expert_audit_expert
  ON expert_audit_events(expert_id, created_at DESC);
