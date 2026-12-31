-- Gate 3: align the existing extracted_emails table with the CTO-approved schema.
-- Migration 011 and 012 are already assigned to Gate 6 and sender Reply-To.
ALTER TABLE extracted_emails
  ALTER COLUMN employee_count TYPE VARCHAR(100)
  USING employee_count::VARCHAR(100);

ALTER TABLE extracted_emails
  DROP CONSTRAINT IF EXISTS unique_email_per_domain,
  ADD CONSTRAINT uq_extracted_email UNIQUE (email),
  ADD CONSTRAINT chk_extracted_email_source_type
    CHECK (source_type IN ('html', 'pdf', 'spreadsheet')),
  ADD CONSTRAINT chk_extracted_email_status
    CHECK (status IN ('pending', 'processing', 'junk', 'invalid', 'catch_all', 'valid', 'enriched')),
  ADD CONSTRAINT chk_extracted_email_lease
    CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_extracted_emails_pending_lock
  ON extracted_emails (status, lease_expires_at)
  WHERE status IN ('pending', 'processing');
