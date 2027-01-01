-- Gate 7: durable retry state and fail-closed campaign dispatch recovery.
ALTER TABLE extracted_emails
  ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ;
ALTER TABLE extracted_emails
  DROP CONSTRAINT IF EXISTS chk_extracted_email_status,
  ADD CONSTRAINT chk_extracted_email_status
    CHECK (status IN ('pending','processing','junk','invalid','catch_all','valid','enriched','suppressed','dead_letter'));
CREATE INDEX IF NOT EXISTS idx_extracted_emails_retry_ready
  ON extracted_emails(status, available_at, discovered_at)
  WHERE status IN ('pending','processing');

ALTER TABLE listmonk_syncs
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
ALTER TABLE listmonk_syncs
  DROP CONSTRAINT IF EXISTS listmonk_syncs_status_check,
  ADD CONSTRAINT listmonk_syncs_status_check
    CHECK (status IN ('pending','processing','synced','failed','suppressed','dead_letter'));
CREATE INDEX IF NOT EXISTS idx_listmonk_syncs_retry_ready
  ON listmonk_syncs(status, next_attempt_at, updated_at)
  WHERE status IN ('pending','failed','processing');

ALTER TABLE sender_send_reservations
  ADD COLUMN IF NOT EXISTS dispatch_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error_code VARCHAR(100);
ALTER TABLE sender_send_reservations
  DROP CONSTRAINT IF EXISTS sender_send_reservations_status_check,
  ADD CONSTRAINT sender_send_reservations_status_check
    CHECK (status IN ('reserved','dispatching','uncertain','sent','failed','expired'));
CREATE INDEX IF NOT EXISTS idx_sender_reservations_inflight
  ON sender_send_reservations(status, reserved_at)
  WHERE status IN ('reserved','dispatching','uncertain');
