# Engineering Handoff Pack v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

## Confirmed Routing & Topology
- Portal & dashboard: `https://leadspulse.uk` (`/main`)
- Campaigns: `https://campaign.leadspulse.uk` (`127.0.0.1:9000`, shared `.leadspulse.uk` cookie scope, Nginx `auth_request`).
- Database: Single PostgreSQL 17 instance / application DB (`leadpulse_uk`); Listmonk uses isolated schema `listmonk` and least-privilege role; no second database, `listmonk-db` container, or persistent staging/dev DB.
- PM2 contract: Reconcile process names, script paths, and memory caps against verified built artifacts before cutover.


## Crawlee Seed Scheduling & Domain Isolation — CTO Decision (2027-01-02)

Implementation contract (authoritative detail: `LEADPULSE_SOURCE_OF_TRUTH.md`, sections 5.2–5.3):

1. `seed_urls.id` remains the primary key; exact URL values are globally unique across all sources.
2. Serper exact result URLs and explicitly supplied URLs, including document deep links, remain independently crawlable even when another seed shares their domain.
3. Crawlee follows only links whose hostname exactly matches the current seed hostname; it never fetches external hostnames in that crawl process.
4. Crawlee records external discoveries as one normalized root seed per external hostname, with `discovery_source = 'crawl_external'`; repeated paths/parents do not create duplicate domain seeds.
5. External domain seeds are claimed and crawled independently.
6. Migration 020 implements the partial unique external-domain invariant without restricting Serper exact-URL targets.

**Status:** CTO approved for implementation on 2027-01-02. Implementation and production verification are tracked separately.
