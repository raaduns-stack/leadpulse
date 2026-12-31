-- Gate 3: durable crawl results and bounded extraction state.
-- CTO-approved schema: email is globally unique; employee_count is VARCHAR(100).
CREATE TABLE IF NOT EXISTS extracted_emails (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  domain VARCHAR(255) NOT NULL,
  source_client_id BIGINT,
  campaign_id BIGINT REFERENCES keyword_campaigns(id) ON DELETE SET NULL,
  keyword VARCHAR(255),
  source_url TEXT NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'html'
    CHECK (source_type IN ('html', 'pdf', 'spreadsheet')),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'junk', 'invalid', 'catch_all', 'valid', 'enriched')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  locked_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  error_message TEXT,
  mx_valid BOOLEAN,
  smtp_status VARCHAR(50),
  full_name VARCHAR(255),
  job_title VARCHAR(255),
  company_name VARCHAR(255),
  industry VARCHAR(255),
  employee_count VARCHAR(100),
  location VARCHAR(255),
  linkedin_url TEXT,
  enriched_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ,
  sync_idempotency_key VARCHAR(128) UNIQUE,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_extracted_email UNIQUE (email),
  CONSTRAINT chk_extracted_email_lease CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_extracted_emails_status_date
  ON extracted_emails (status, discovered_at DESC);
CREATE INDEX IF NOT EXISTS idx_extracted_emails_pending_lock
  ON extracted_emails (status, lease_expires_at)
  WHERE status IN ('pending', 'processing');
CREATE INDEX IF NOT EXISTS idx_extracted_emails_sync_queue
  ON extracted_emails (status, synced_at)
  WHERE status IN ('valid', 'enriched') AND synced_at IS NULL;
