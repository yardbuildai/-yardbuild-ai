-- YARD BUILD AI — customer requests, messages and document metadata
-- TEST branch only. Additive migration; does not alter authentication or admin tables.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customer_requests (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customer_requests_customer_updated
  ON customer_requests(customer_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_requests_status_updated
  ON customer_requests(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS customer_request_messages (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  sender_type TEXT NOT NULL
    CHECK (sender_type IN ('customer', 'team', 'system')),
  sender_id TEXT,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (request_id) REFERENCES customer_requests(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customer_request_messages_request_created
  ON customer_request_messages(request_id, created_at ASC);

CREATE TABLE IF NOT EXISTS customer_request_documents (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  uploaded_by_type TEXT NOT NULL
    CHECK (uploaded_by_type IN ('customer', 'team')),
  uploaded_by_id TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  storage_key TEXT NOT NULL UNIQUE,
  encryption_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (encryption_status IN ('pending', 'encrypted', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (request_id) REFERENCES customer_requests(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customer_request_documents_request
  ON customer_request_documents(request_id, created_at ASC);
