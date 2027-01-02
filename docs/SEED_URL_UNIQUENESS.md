# Seed URL global uniqueness

**CTO decision:** 2027-01-02

A seed URL is a globally unique key in `public.seed_urls`. An exact URL value can be stored only once in the table, regardless of `hop_depth`, campaign, discovery source, status, or caller.

- Database invariant: `UNIQUE (url)`.
- All insertion paths use `ON CONFLICT (url) DO NOTHING`.
- Migration `018_seed_url_global_uniqueness.sql` consolidates existing exact-URL duplicates, retaining one canonical row (queued, then done, then pending, then dead-letter/failed; hop depth and original creation order break ties), and replaces the prior `UNIQUE (url, hop_depth)` constraint.
- URL string normalization remains the responsibility of each existing URL ingestion/normalization path; this decision prevents repeated identical stored URL values and does not redefine URL canonicalization.
