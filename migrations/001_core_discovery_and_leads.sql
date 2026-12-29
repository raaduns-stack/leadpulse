-- LeadPulse / CrawlForge v2.2 core discovery and lead schema.
-- Prepared for PR review. This migration is intentionally compatible with
-- migrations 004-006 on feat/gate2-consolidated-main.
-- system_settings is created by 004_admin_settings_llm.sql so that migration
-- 004 can establish its LLM columns before 005/006 extend it.

CREATE TABLE IF NOT EXISTS keyword_campaigns (
  id BIGSERIAL PRIMARY KEY,
  keyword VARCHAR(255) NOT NULL,
  country_code VARCHAR(10) NOT NULL DEFAULT 'za',
  schedule_type VARCHAR(20) NOT NULL DEFAULT 'once'
    CHECK (schedule_type IN ('once', 'daily')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TIMESTAMPTZ,
  urls_discovered INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS serper_query_rules (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  query_template TEXT NOT NULL,
  when_conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  stop_on_match BOOLEAN NOT NULL DEFAULT TRUE,
  max_queries_per_record INTEGER NOT NULL DEFAULT 3
    CHECK (max_queries_per_record BETWEEN 0 AND 20),
  seed_hop_depth SMALLINT NOT NULL DEFAULT 0 CHECK (seed_hop_depth >= 0),
  serper_options JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily_request_cap INTEGER NOT NULL DEFAULT 500
    CHECK (daily_request_cap >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_serper_rules_active_priority
  ON serper_query_rules (priority, id) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS client_record_claims (
  client_record_id BIGINT PRIMARY KEY,
  random_bucket SMALLINT NOT NULL CHECK (random_bucket BETWEEN 0 AND 1023),
  status VARCHAR(24) NOT NULL DEFAULT 'unclaimed'
    CHECK (status IN ('unclaimed', 'leased', 'consumed', 'suppressed', 'failed')),
  leased_by VARCHAR(100),
  lease_expires_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  queries_executed INTEGER NOT NULL DEFAULT 0 CHECK (queries_executed >= 0),
  seeds_enqueued INTEGER NOT NULL DEFAULT 0 CHECK (seeds_enqueued >= 0),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'leased') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_client_claims_bucket_poll
  ON client_record_claims (status, random_bucket, client_record_id)
  WHERE status = 'unclaimed';
CREATE INDEX IF NOT EXISTS idx_client_claims_lease_reaper
  ON client_record_claims (status, lease_expires_at)
  WHERE status = 'leased';

CREATE TABLE IF NOT EXISTS seed_urls (
  id BIGSERIAL PRIMARY KEY,
  url TEXT NOT NULL,
  domain VARCHAR(255) NOT NULL,
  source_client_id BIGINT,
  campaign_id BIGINT REFERENCES keyword_campaigns(id) ON DELETE SET NULL,
  discovery_source VARCHAR(30) NOT NULL DEFAULT 'record_queue'
    CHECK (discovery_source IN ('record_queue', 'keyword_fallback', 'bulk_fallback')),
  keyword VARCHAR(255),
  hop_depth SMALLINT NOT NULL DEFAULT 0 CHECK (hop_depth >= 0),
  discovered_from TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'queued', 'done', 'failed', 'dead_letter')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries INTEGER NOT NULL DEFAULT 3 CHECK (max_retries >= 0),
  queued_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_seed_urls_url_hop UNIQUE (url, hop_depth)
);
CREATE INDEX IF NOT EXISTS idx_seed_urls_poll
  ON seed_urls (status, hop_depth, id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_seed_urls_recovery
  ON seed_urls (status, lease_expires_at) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS idx_seed_urls_domain ON seed_urls (domain);

CREATE TABLE IF NOT EXISTS suppression_list (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE,
  domain VARCHAR(255) UNIQUE,
  reason VARCHAR(100) NOT NULL DEFAULT 'opt_out',
  source VARCHAR(50) NOT NULL DEFAULT 'manual',
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_suppression_target
    CHECK (email IS NOT NULL OR domain IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS extracted_emails (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  domain VARCHAR(255) NOT NULL,
  source_client_id BIGINT,
  campaign_id BIGINT REFERENCES keyword_campaigns(id) ON DELETE SET NULL,
  keyword VARCHAR(255),
  source_url TEXT NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'html',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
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
  employee_count INTEGER,
  location VARCHAR(255),
  linkedin_url TEXT,
  enriched_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ,
  sync_idempotency_key VARCHAR(128) UNIQUE,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_email_per_domain UNIQUE (email, domain)
);
CREATE INDEX IF NOT EXISTS idx_extracted_emails_status_date
  ON extracted_emails (status, discovered_at DESC);
CREATE INDEX IF NOT EXISTS idx_extracted_emails_sync_queue
  ON extracted_emails (status, synced_at)
  WHERE status IN ('valid', 'enriched') AND synced_at IS NULL;
