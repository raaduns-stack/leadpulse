-- Gate 5: auditable suppression state and retry-safe Listmonk segment sync.
ALTER TABLE extracted_emails
  DROP CONSTRAINT IF EXISTS chk_extracted_email_status,
  ADD CONSTRAINT chk_extracted_email_status
    CHECK (status IN ('pending','processing','junk','invalid','catch_all','valid','enriched','suppressed'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_suppression_email_ci ON suppression_list(lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppression_domain_ci ON suppression_list(lower(domain)) WHERE domain IS NOT NULL;

ALTER TABLE suppression_list
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS suppression_audit (
  id BIGSERIAL PRIMARY KEY,
  suppression_id BIGINT REFERENCES suppression_list(id) ON DELETE SET NULL,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(24) NOT NULL CHECK (action IN ('created','updated','applied_to_leads','listmonk_blocked','listmonk_sync_failed')),
  target_email VARCHAR(255),
  target_domain VARCHAR(255),
  reason VARCHAR(100) NOT NULL,
  source VARCHAR(50) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (target_email IS NOT NULL OR target_domain IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_suppression_audit_created ON suppression_audit(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suppression_audit_target_email ON suppression_audit(lower(target_email)) WHERE target_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_suppression_audit_target_domain ON suppression_audit(lower(target_domain)) WHERE target_domain IS NOT NULL;

-- A suppressed lead cannot be revived by a crawler or enrichment worker.
CREATE OR REPLACE FUNCTION leadpulse_preserve_suppressed_status()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (
      SELECT 1 FROM suppression_list s
       WHERE (s.email IS NOT NULL AND lower(s.email)=lower(NEW.email))
          OR (s.domain IS NOT NULL AND lower(s.domain)=lower(NEW.domain))
    ) THEN
      NEW.status := 'suppressed';
      NEW.locked_at := NULL;
      NEW.lease_expires_at := NULL;
    END IF;
  ELSIF OLD.status = 'suppressed' AND NEW.status <> 'suppressed' THEN
    NEW.status := 'suppressed';
    NEW.locked_at := NULL;
    NEW.lease_expires_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_preserve_suppressed_lead_status ON extracted_emails;
CREATE TRIGGER trg_preserve_suppressed_lead_status
BEFORE INSERT OR UPDATE OF status ON extracted_emails
FOR EACH ROW EXECUTE FUNCTION leadpulse_preserve_suppressed_status();

CREATE TABLE IF NOT EXISTS listmonk_syncs (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES extracted_emails(id) ON DELETE CASCADE,
  list_id BIGINT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','synced','failed','suppressed')),
  listmonk_subscriber_id BIGINT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lead_id, list_id),
  CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_listmonk_syncs_retry
  ON listmonk_syncs(status, updated_at)
  WHERE status IN ('pending','failed');

-- Backfill existing suppression decisions into the lead status before workers resume.
UPDATE extracted_emails e
   SET status='suppressed', locked_at=NULL, lease_expires_at=NULL, updated_at=NOW()
 WHERE EXISTS (
   SELECT 1 FROM suppression_list s
    WHERE (s.email IS NOT NULL AND lower(s.email)=lower(e.email))
       OR (s.domain IS NOT NULL AND lower(s.domain)=lower(e.domain))
 );
