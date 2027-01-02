-- CTO decision 2027-01-02: a seed URL may exist only once, independent of hop depth or source.
-- Keep one canonical row per exact URL before installing the global unique constraint.
BEGIN;

WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY url
           ORDER BY CASE status
             WHEN 'queued' THEN 0
             WHEN 'done' THEN 1
             WHEN 'pending' THEN 2
             WHEN 'dead_letter' THEN 3
             WHEN 'failed' THEN 4
             ELSE 5
           END,
           hop_depth ASC,
           created_at ASC,
           id ASC
         ) AS position
    FROM seed_urls
)
DELETE FROM seed_urls AS seed
 USING ranked
 WHERE seed.id = ranked.id
   AND ranked.position > 1;

ALTER TABLE seed_urls DROP CONSTRAINT IF EXISTS uq_seed_urls_url_hop;
ALTER TABLE seed_urls DROP CONSTRAINT IF EXISTS seed_urls_url_hop_key;
ALTER TABLE seed_urls ADD CONSTRAINT uq_seed_urls_url UNIQUE (url);

COMMIT;
