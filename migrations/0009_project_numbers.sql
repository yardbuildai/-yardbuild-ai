-- YARD BUILD AI — project identity and human-readable project numbers.
-- Additive migration: existing requests and their messages/documents remain intact.
PRAGMA foreign_keys = ON;

ALTER TABLE customer_requests ADD COLUMN project_number TEXT;

-- Preserve existing records and give each one a stable legacy project reference.
UPDATE customer_requests
   SET project_number = 'YB-OLD-' || upper(replace(id, '-', ''))
 WHERE project_number IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_requests_project_number
  ON customer_requests(project_number);

-- Atomic yearly sequence used by the project-creation endpoint.
CREATE TABLE IF NOT EXISTS project_number_sequences (
  year TEXT PRIMARY KEY,
  next_number INTEGER NOT NULL CHECK (next_number >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
