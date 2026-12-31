-- Separate the remote source batch cache from LeadPulse's internal client/result repository.
-- The existing public.clients table was verified empty before this controlled repurpose.
CREATE TABLE IF NOT EXISTS public.remote_clients (
  id BIGSERIAL PRIMARY KEY,
  source_client_id BIGINT NOT NULL UNIQUE,
  company TEXT,
  website TEXT,
  email TEXT,
  firstname TEXT,
  lastname TEXT,
  title TEXT,
  industry TEXT,
  city TEXT,
  company_city TEXT,
  country TEXT,
  linkedin TEXT,
  employees INTEGER,
  random_bucket SMALLINT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  import_batch_date DATE NOT NULL DEFAULT CURRENT_DATE
);
CREATE INDEX IF NOT EXISTS remote_clients_batch_date_idx
  ON public.remote_clients (import_batch_date, id);
CREATE INDEX IF NOT EXISTS remote_clients_website_idx
  ON public.remote_clients (id) WHERE website IS NOT NULL AND btrim(website) <> '';

ALTER TABLE public.clients
  DROP COLUMN IF EXISTS random_bucket,
  ADD COLUMN IF NOT EXISTS source_client_id BIGINT,
  ADD COLUMN IF NOT EXISTS crawl_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS crawl_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS crawl_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS crawl_error TEXT,
  ADD COLUMN IF NOT EXISTS last_crawled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS enrichment_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS enriched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS enrichment_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.clients
  ADD CONSTRAINT clients_crawl_status_check
    CHECK (crawl_status IN ('pending', 'processing', 'completed', 'failed')),
  ADD CONSTRAINT clients_enrichment_status_check
    CHECK (enrichment_status IN ('pending', 'processing', 'completed', 'failed', 'skipped'));
CREATE UNIQUE INDEX IF NOT EXISTS clients_source_client_id_uidx
  ON public.clients (source_client_id) WHERE source_client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS clients_crawl_status_idx
  ON public.clients (crawl_status, created_at DESC);
CREATE INDEX IF NOT EXISTS clients_enrichment_status_idx
  ON public.clients (enrichment_status, updated_at DESC);
