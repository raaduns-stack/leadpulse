# Seed URL and domain uniqueness

**CTO decision:** 2027-01-02

`public.seed_urls` uses `id` as its primary key and enforces two distinct ingestion invariants:

- **Global exact-URL uniqueness:** `UNIQUE (url)` applies to every seed. An identical URL is stored once regardless of source, campaign, hop depth, or status. Distinct Serper result URLs and explicitly supplied URLs—including document deep links—remain independent crawl targets even if their domain already has a seed.
- **Crawlee external-domain uniqueness:** rows with `discovery_source = 'crawl_external'` have a partial unique index on normalized `domain`. Crawlee stores one normalized root URL per external hostname, regardless of how many parent pages or paths link to it. The referring page is retained in `discovered_from`.

Crawlee follows only same-hostname links for the seed currently being processed. It does not fetch an external hostname in that process. An external hostname is queued as one root seed and is crawled separately when claimed. Serper URLs are not subject to the Crawlee external-domain uniqueness index.

- Migration `019_seed_url_global_uniqueness.sql` consolidates exact-URL duplicates and installs `UNIQUE (url)`.
- Migration `020_crawlee_unique_external_domain.sql` consolidates legacy Crawlee external discoveries to one normalized root per domain, labels them `crawl_external`, and installs the partial unique domain index.
- Crawlee external insertion uses `ON CONFLICT DO NOTHING` to handle either uniqueness invariant.
