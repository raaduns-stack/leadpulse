-- Gate 4: dynamic scrubbing, verification and enrichment controls.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS filter_role_based_emails BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reacher_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reacher_endpoint_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:8085/v0/check_email',
  ADD COLUMN IF NOT EXISTS enrichment_provider VARCHAR(32) NOT NULL DEFAULT 'searxng_smolagents'
    CHECK (enrichment_provider IN ('searxng_smolagents', 'disabled')),
  ADD COLUMN IF NOT EXISTS searxng_endpoint_url TEXT NOT NULL DEFAULT 'http://searxng:8080/search?format=json',
  ADD COLUMN IF NOT EXISTS smolagents_endpoint_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:8090/enrich',
  ADD COLUMN IF NOT EXISTS enrichment_concurrency INTEGER NOT NULL DEFAULT 2 CHECK (enrichment_concurrency > 0),
  ADD COLUMN IF NOT EXISTS enrichment_min_delay_seconds NUMERIC(8,2) NOT NULL DEFAULT 2 CHECK (enrichment_min_delay_seconds >= 0),
  ADD COLUMN IF NOT EXISTS enrichment_max_jitter_seconds NUMERIC(8,2) NOT NULL DEFAULT 5 CHECK (enrichment_max_jitter_seconds >= 0),
  ADD COLUMN IF NOT EXISTS enrichment_daily_request_cap INTEGER NOT NULL DEFAULT 5000 CHECK (enrichment_daily_request_cap >= 0),
  ADD COLUMN IF NOT EXISTS enrichment_searxng_engines TEXT[] NOT NULL DEFAULT ARRAY['google','bing','duckduckgo']::TEXT[],
  ADD COLUMN IF NOT EXISTS enrichment_retry_limit INTEGER NOT NULL DEFAULT 2 CHECK (enrichment_retry_limit >= 0),
  ADD COLUMN IF NOT EXISTS enrichment_timeout_seconds INTEGER NOT NULL DEFAULT 25 CHECK (enrichment_timeout_seconds BETWEEN 1 AND 300),
  ADD COLUMN IF NOT EXISTS proxy_urls TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS proxy_urls_enc TEXT;

CREATE TABLE IF NOT EXISTS enrichment_company_cache (
  domain VARCHAR(255) PRIMARY KEY,
  full_name VARCHAR(255),
  job_title VARCHAR(255),
  company_name VARCHAR(255),
  industry VARCHAR(255),
  employee_count INTEGER,
  location VARCHAR(255),
  linkedin_url TEXT,
  enriched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS enrichment_daily_usage (
  usage_date DATE PRIMARY KEY DEFAULT CURRENT_DATE,
  requests_used INTEGER NOT NULL DEFAULT 0 CHECK (requests_used >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_extracted_emails_gate4_pending
  ON extracted_emails (discovered_at, id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_extracted_emails_gate4_lease
  ON extracted_emails (lease_expires_at)
  WHERE status = 'processing';
