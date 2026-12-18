ALTER TABLE announcements
  ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;

ALTER TABLE announcements
  DROP CONSTRAINT IF EXISTS chk_announcements_window;

ALTER TABLE announcements
  ADD CONSTRAINT chk_announcements_window
  CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at);

-- Down Migration
BEGIN;
ALTER TABLE announcements DROP CONSTRAINT IF EXISTS chk_announcements_window;
ALTER TABLE announcements DROP COLUMN IF EXISTS ends_at;
ALTER TABLE announcements DROP COLUMN IF EXISTS starts_at;
COMMIT;
