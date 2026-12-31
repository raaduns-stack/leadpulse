-- Gate 6: sender inventory, atomic reservations, dispatch audit and feedback idempotency.
CREATE TABLE IF NOT EXISTS campaign_senders (
  id BIGSERIAL PRIMARY KEY,
  label VARCHAR(120) NOT NULL,
  sender_name VARCHAR(255) NOT NULL,
  sender_email VARCHAR(255) NOT NULL,
  provider_type VARCHAR(32) NOT NULL CHECK (provider_type IN ('custom_smtp','google_apps_script')),
  smtp_host VARCHAR(255), smtp_port INTEGER NOT NULL DEFAULT 587 CHECK (smtp_port BETWEEN 1 AND 65535),
  smtp_secure BOOLEAN NOT NULL DEFAULT FALSE, smtp_user VARCHAR(255), smtp_pass_enc TEXT,
  imap_host VARCHAR(255), imap_port INTEGER NOT NULL DEFAULT 993 CHECK (imap_port BETWEEN 1 AND 65535),
  imap_secure BOOLEAN NOT NULL DEFAULT TRUE, imap_user VARCHAR(255), imap_pass_enc TEXT,
  apps_script_url_enc TEXT, apps_script_secret_enc TEXT,
  daily_limit INTEGER NOT NULL DEFAULT 100 CHECK (daily_limit > 0),
  min_delay_seconds INTEGER NOT NULL DEFAULT 45 CHECK (min_delay_seconds >= 0),
  max_jitter_seconds INTEGER NOT NULL DEFAULT 30 CHECK (max_jitter_seconds >= 0),
  last_sent_at TIMESTAMPTZ, last_reserved_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  health_status VARCHAR(30) NOT NULL DEFAULT 'healthy' CHECK (health_status IN ('healthy','quota_reached','auth_error','paused')),
  last_error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((provider_type <> 'custom_smtp') OR (smtp_host IS NOT NULL AND smtp_user IS NOT NULL AND smtp_pass_enc IS NOT NULL)),
  CHECK ((provider_type <> 'google_apps_script') OR (apps_script_url_enc IS NOT NULL AND apps_script_secret_enc IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_campaign_senders_eligible ON campaign_senders(is_active,health_status,last_sent_at,id);
CREATE TABLE IF NOT EXISTS sender_send_reservations (
  id UUID PRIMARY KEY,
  sender_id BIGINT NOT NULL REFERENCES campaign_senders(id) ON DELETE CASCADE,
  recipient_email VARCHAR(255) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  campaign_id BIGINT,
  status VARCHAR(16) NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','sent','failed','expired')),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sender_reservations_quota ON sender_send_reservations(sender_id,reserved_at) WHERE status='reserved';
CREATE TABLE IF NOT EXISTS sender_send_logs (
  id BIGSERIAL PRIMARY KEY,
  sender_id BIGINT NOT NULL REFERENCES campaign_senders(id) ON DELETE CASCADE,
  recipient_email VARCHAR(255) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  provider_message_id TEXT, campaign_id BIGINT
);
CREATE INDEX IF NOT EXISTS idx_sender_logs_rolling ON sender_send_logs(sender_id,sent_at DESC);
CREATE TABLE IF NOT EXISTS campaign_feedback_events (
  id BIGSERIAL PRIMARY KEY,
  provider_event_id VARCHAR(255) NOT NULL UNIQUE,
  recipient_email VARCHAR(255) NOT NULL,
  event_type VARCHAR(32) NOT NULL CHECK (event_type IN ('reply','hard_bounce','unsubscribe','complaint')),
  campaign_id BIGINT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_campaign_feedback_pending ON campaign_feedback_events(received_at,id) WHERE processed_at IS NULL;
