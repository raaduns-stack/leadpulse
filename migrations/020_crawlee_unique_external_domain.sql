-- CTO decision 2027-01-02: one Crawlee-discovered seed per normalized external domain.
-- Serper and explicitly supplied URLs remain independently crawlable by exact URL.

ALTER TABLE seed_urls DROP CONSTRAINT IF EXISTS seed_urls_discovery_source_check;
ALTER TABLE seed_urls ADD CONSTRAINT seed_urls_discovery_source_check
  CHECK (discovery_source IN ('record_queue', 'keyword_fallback', 'bulk_fallback', 'crawl_external'));

-- Consolidate legacy Crawlee-discovered rows (hop depth > 0 with a referring page).
WITH candidates AS (
  SELECT id,
         lower(regexp_replace(domain, '^www[.]', '')) AS normalized_domain,
         ROW_NUMBER() OVER (
           PARTITION BY lower(regexp_replace(domain, '^www[.]', ''))
           ORDER BY CASE status WHEN 'queued' THEN 0 WHEN 'pending' THEN 1 WHEN 'done' THEN 2
             WHEN 'dead_letter' THEN 3 WHEN 'failed' THEN 4 ELSE 5 END,
             created_at ASC, id ASC
         ) AS position
    FROM seed_urls
   WHERE hop_depth > 0 AND discovered_from IS NOT NULL
)
DELETE FROM seed_urls s USING candidates c
 WHERE s.id = c.id AND c.position > 1;

-- Preserve any existing explicit seed that already represents the normalized root URL.
WITH legacy AS (
  SELECT id, regexp_replace(url, '^(https?://)(www[.])?([^/:?#]+).*$', '\1\3/') AS root_url
    FROM seed_urls
   WHERE hop_depth > 0 AND discovered_from IS NOT NULL
)
DELETE FROM seed_urls crawl USING legacy l, seed_urls explicit
 WHERE crawl.id = l.id AND explicit.url = l.root_url
   AND explicit.id <> crawl.id AND explicit.discovery_source <> 'crawl_external';

UPDATE seed_urls
   SET domain = lower(regexp_replace(domain, '^www[.]', '')),
       url = regexp_replace(url, '^(https?://)(www[.])?([^/:?#]+).*$', '\1\3/'),
       discovery_source = 'crawl_external'
 WHERE hop_depth > 0 AND discovered_from IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_seed_urls_crawl_external_domain
  ON seed_urls (domain)
  WHERE discovery_source = 'crawl_external';
