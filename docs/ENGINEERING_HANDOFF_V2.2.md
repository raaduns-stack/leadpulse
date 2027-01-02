# Engineering Handoff Pack v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

## Confirmed Routing & Topology
- Portal & dashboard: `https://leadspulse.uk` (`/main`)
- Campaigns: `https://campaign.leadspulse.uk` (`127.0.0.1:9000`, shared `.leadspulse.uk` cookie scope, Nginx `auth_request`).
- Database: Single PostgreSQL 17 instance / application DB (`leadpulse_uk`); Listmonk uses isolated schema `listmonk` and least-privilege role; no second database, `listmonk-db` container, or persistent staging/dev DB.
- PM2 contract: Reconcile process names, script paths, and memory caps against verified built artifacts before cutover.


## Crawlee Seed Scheduling & Domain Isolation — CTO Decision (2027-01-02)

Implementation contract (authoritative detail: `LEADPULSE_SOURCE_OF_TRUTH.md`, section 5.3):

1. Prefer a claimable normalized base-domain/root seed over path-level seeds for that same domain.
2. Consume same-domain discovered path seeds only as fallback when the base-domain seed is unavailable for processing.
3. Discover external-domain URLs and persist them as independent pending seeds; never follow them inside the current domain's crawl.
4. Keep independent external-domain seed processing enabled and preserve directly supplied/Serper seed URLs.
5. Do not interpret domain isolation as dropping external discoveries, nor domain-first priority as suppressing valid URL seeds.

**Status:** Requirement approved by CTO on 2027-01-02. Implementation and production verification remain separate deliverables; this handoff update does not claim them complete.
