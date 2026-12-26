CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY DEFAULT ('ann-' || gen_random_uuid()::text),
  type TEXT NOT NULL CHECK (type IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_announcements_created_at_id
  ON announcements (created_at ASC, id ASC);

-- Down Migration
-- lint-migrations: allow DROP TABLE   reason: rollback removes the table created by this migration
BEGIN;
DROP INDEX IF EXISTS idx_announcements_created_at_id;
DROP TABLE IF EXISTS announcements;
COMMIT;
