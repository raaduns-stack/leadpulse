-- CTO decision 2027-01-02: Serper results are exact URL targets, not domain seeds.
-- Keep their deep links independently crawlable and outside the Crawlee domain index.
ALTER TABLE seed_urls DROP CONSTRAINT IF EXISTS seed_urls_discovery_source_check;
ALTER TABLE seed_urls ADD CONSTRAINT seed_urls_discovery_source_check
  CHECK (discovery_source IN ('record_queue', 'keyword_fallback', 'bulk_fallback', 'crawl_external', 'serper_result'));

-- Historical Serper campaign rows and query-provenance rows are exact URL targets.
-- Do not reclassify primary record website seeds, which have no query provenance.
UPDATE seed_urls
   SET discovery_source = 'serper_result'
 WHERE discovery_source = 'keyword_fallback'
    OR (discovery_source = 'record_queue' AND discovered_from IS NOT NULL
        AND discovered_from !~* '^https?://');
