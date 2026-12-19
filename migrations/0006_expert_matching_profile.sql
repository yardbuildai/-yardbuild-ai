-- YARD BUILD AI — expert matching profile fields
-- TEST only. Additive extension; preserves all existing expert records.
ALTER TABLE experts ADD COLUMN languages_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE experts ADD COLUMN service_areas_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE experts ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (availability_status IN ('available', 'limited', 'unavailable', 'unknown'));
ALTER TABLE experts ADD COLUMN workload_capacity INTEGER
  CHECK (workload_capacity IS NULL OR workload_capacity BETWEEN 0 AND 100);
ALTER TABLE experts ADD COLUMN rating_average REAL
  CHECK (rating_average IS NULL OR rating_average BETWEEN 0 AND 5);
ALTER TABLE experts ADD COLUMN completed_jobs INTEGER NOT NULL DEFAULT 0
  CHECK (completed_jobs >= 0);
CREATE INDEX IF NOT EXISTS idx_experts_matching
  ON experts(status, availability_status, experience_years);
