-- Gate 2 Discovery Workflows Ledger & Rules Schema
CREATE TABLE IF NOT EXISTS suppression_list (
  id BIGSERIAL PRIMARY KEY,
  email TEXT,
  domain TEXT,
  reason TEXT NOT NULL DEFAULT 'manual',
  source TEXT NOT NULL DEFAULT 'gate2_pre_seed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_suppression_target CHECK (email IS NOT NULL OR domain IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_suppression_email ON suppression_list (LOWER(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_suppression_domain ON suppression_list (LOWER(domain)) WHERE domain IS NOT NULL;

CREATE TABLE IF NOT EXISTS client_record_claims (
  id BIGSERIAL PRIMARY KEY,
  source_record_id TEXT NOT NULL UNIQUE,
  random_bucket SMALLINT NOT NULL CHECK (random_bucket BETWEEN 0 AND 1023),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'leased', 'consumed', 'skipped_suppressed', 'error')),
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_claims_bucket_poll
  ON client_record_claims (random_bucket, status, lease_expires_at)
  WHERE status IN ('pending', 'leased');

CREATE TABLE IF NOT EXISTS seed_urls (
  id BIGSERIAL PRIMARY KEY,
  url TEXT NOT NULL,
  root_origin TEXT NOT NULL,
  hop_depth SMALLINT NOT NULL DEFAULT 0 CHECK (hop_depth >= 0),
  source_type TEXT NOT NULL CHECK (source_type IN ('direct_website', 'serper_rule', 'keyword_fallback', 'bulk_url')),
  source_record_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'done', 'failed', 'dead_letter')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (url, hop_depth)
);

CREATE INDEX IF NOT EXISTS idx_seed_urls_poll
  ON seed_urls (hop_depth ASC, id ASC)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS serper_query_rules (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  template TEXT NOT NULL,
  when_conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  stop_on_match BOOLEAN NOT NULL DEFAULT TRUE,
  max_queries_per_record SMALLINT NOT NULL DEFAULT 1 CHECK (max_queries_per_record >= 1),
  seed_hop_depth SMALLINT NOT NULL DEFAULT 0 CHECK (seed_hop_depth >= 0),
  serper_options JSONB NOT NULL DEFAULT '{"gl":"za","hl":"en","num":10}'::jsonb,
  domain_allowlist TEXT[] NOT NULL DEFAULT '{}',
  domain_blocklist TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discovery_spend_state (
  day_utc DATE PRIMARY KEY,
  requests_used INTEGER NOT NULL DEFAULT 0,
  daily_request_cap INTEGER NOT NULL DEFAULT 500,
  paused_until TIMESTAMPTZ,
  pause_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
