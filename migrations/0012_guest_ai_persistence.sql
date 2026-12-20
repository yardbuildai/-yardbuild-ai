-- Persistent guest AI consultations and encrypted photo attachments.
-- TEST branch only. Additive migration.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS guest_ai_conversations (
  id TEXT PRIMARY KEY,
  ip_hash TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','el','ru','de','ro')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','expired')),
  customer_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  claimed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_guest_ai_conversations_updated
  ON guest_ai_conversations(updated_at DESC);

CREATE TABLE IF NOT EXISTS guest_ai_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (conversation_id) REFERENCES guest_ai_conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_guest_ai_messages_conversation
  ON guest_ai_messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS guest_ai_documents (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  storage_key TEXT NOT NULL UNIQUE,
  encryption_status TEXT NOT NULL DEFAULT 'encrypted' CHECK (encryption_status IN ('encrypted','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (conversation_id) REFERENCES guest_ai_conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_guest_ai_documents_conversation
  ON guest_ai_documents(conversation_id, created_at ASC);
