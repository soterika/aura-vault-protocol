-- Add notification preference columns to user_preferences (Issue #1207)
ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS notify_on_harvest BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS harvest_threshold_usd NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notify_on_deposit BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill existing rows with defaults (all false / 0)
UPDATE user_preferences
SET
  notify_on_harvest = COALESCE(notify_on_harvest, FALSE),
  harvest_threshold_usd = COALESCE(harvest_threshold_usd, 0),
  notify_on_deposit = COALESCE(notify_on_deposit, FALSE);

-- Down Migration
BEGIN;
ALTER TABLE user_preferences
  DROP COLUMN IF EXISTS notify_on_deposit,
  DROP COLUMN IF EXISTS harvest_threshold_usd,
  DROP COLUMN IF EXISTS notify_on_harvest;
COMMIT;
