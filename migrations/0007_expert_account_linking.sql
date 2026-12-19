-- YARD BUILD AI — link expert profiles to customer accounts and support secure invitations.
-- TEST branch only. Additive migration; existing customer/admin authentication remains unchanged.

PRAGMA foreign_keys = ON;

ALTER TABLE experts
  ADD COLUMN customer_account_id TEXT
  REFERENCES customer_accounts(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_experts_customer_account
  ON experts(customer_account_id)
  WHERE customer_account_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS expert_invitations (
  id TEXT PRIMARY KEY,
  expert_id TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_customer_id TEXT,
  revoked_at TEXT,
  created_by TEXT COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (expert_id) REFERENCES experts(id) ON DELETE CASCADE,
  FOREIGN KEY (accepted_customer_id) REFERENCES customer_accounts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_expert_invitations_expert_created
  ON expert_invitations(expert_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expert_invitations_email_expiry
  ON expert_invitations(email, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expert_invitations_one_pending_per_expert
  ON expert_invitations(expert_id)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
