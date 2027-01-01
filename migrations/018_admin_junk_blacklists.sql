-- Admin-managed junk blacklists. Rules are durable and apply to existing and future leads.
CREATE TABLE IF NOT EXISTS lead_email_prefix_blacklist (
  id BIGSERIAL PRIMARY KEY,
  pattern VARCHAR(100) NOT NULL,
  reason VARCHAR(200) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (length(trim(pattern)) BETWEEN 1 AND 100),
  CHECK (length(trim(reason)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_email_prefix_blacklist_pattern
  ON lead_email_prefix_blacklist (lower(pattern));
CREATE TABLE IF NOT EXISTS lead_domain_blacklist (
  id BIGSERIAL PRIMARY KEY,
  pattern VARCHAR(253) NOT NULL,
  reason VARCHAR(200) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (length(trim(pattern)) BETWEEN 1 AND 253),
  CHECK (length(trim(reason)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_domain_blacklist_pattern
  ON lead_domain_blacklist (lower(pattern));

CREATE OR REPLACE FUNCTION public.leadpulse_blacklist_match(candidate TEXT, rule TEXT, rule_kind TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  normalized_candidate TEXT := lower(trim(candidate));
  normalized_rule TEXT := lower(trim(rule));
  regex TEXT := '^';
  ch TEXT;
  i INTEGER;
BEGIN
  IF normalized_candidate = '' OR normalized_rule = '' THEN RETURN FALSE; END IF;
  IF rule_kind = 'domain' THEN
    normalized_candidate := regexp_replace(normalized_candidate, '^\.+|\.+$', '', 'g');
    IF left(normalized_rule, 1) = '.' THEN normalized_rule := '*' || normalized_rule; END IF;
    IF normalized_rule = '*.gov' THEN
      RETURN normalized_candidate ~* '^[a-z0-9-]+(\.[a-z0-9-]+)*\.gov(\.[a-z0-9-]+)*$';
    END IF;
  ELSIF rule_kind <> 'prefix' THEN
    RETURN FALSE;
  END IF;
  IF normalized_rule = '*' THEN RETURN TRUE; END IF;
  FOR i IN 1..length(normalized_rule) LOOP
    ch := substr(normalized_rule, i, 1);
    IF ch = '*' THEN
      regex := regex || '.*';
    ELSIF ch = '?' THEN
      regex := regex || '.';
    ELSIF ch = '.' OR ch = '+' THEN
      regex := regex || chr(92) || ch;
    ELSE
      regex := regex || ch;
    END IF;
  END LOOP;
  regex := regex || '$';
  RETURN normalized_candidate ~* regex;
END;
$$;

-- Apply all active rules to records already stored. Keep the lead and record the
-- exact rule in error_message; do not delete records or alter suppression state.
UPDATE extracted_emails e
SET status = 'junk',
    error_message = COALESCE((
      SELECT 'Admin blacklist prefix: ' || b.pattern
      FROM lead_email_prefix_blacklist b
      WHERE b.active AND public.leadpulse_blacklist_match(split_part(e.email, '@', 1), b.pattern, 'prefix')
      ORDER BY b.id LIMIT 1
    ), (
      SELECT 'Admin blacklist domain: ' || b.pattern
      FROM lead_domain_blacklist b
      WHERE b.active AND public.leadpulse_blacklist_match(e.domain, b.pattern, 'domain')
      ORDER BY b.id LIMIT 1
    )),
    locked_at = NULL,
    lease_expires_at = NULL,
    available_at = NULL,
    updated_at = NOW()
WHERE e.status <> 'suppressed'
  AND (
    EXISTS (SELECT 1 FROM lead_email_prefix_blacklist b WHERE b.active AND public.leadpulse_blacklist_match(split_part(e.email, '@', 1), b.pattern, 'prefix'))
    OR EXISTS (SELECT 1 FROM lead_domain_blacklist b WHERE b.active AND public.leadpulse_blacklist_match(e.domain, b.pattern, 'domain'))
  );
