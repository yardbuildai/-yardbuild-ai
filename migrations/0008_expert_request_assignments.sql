-- YARD BUILD AI — controlled assignment of customer requests to activated experts.
-- TEST only. Additive migration; customer ownership and existing request data remain unchanged.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS expert_request_assignments (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  expert_id TEXT NOT NULL,
  assigned_by TEXT COLLATE NOCASE,
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'completed', 'revoked')),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (request_id) REFERENCES customer_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (expert_id) REFERENCES experts(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expert_request_one_active_assignment
  ON expert_request_assignments(request_id)
  WHERE status IN ('assigned', 'in_progress');

CREATE INDEX IF NOT EXISTS idx_expert_assignments_expert_status
  ON expert_request_assignments(expert_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_expert_assignments_request
  ON expert_request_assignments(request_id, assigned_at DESC);
