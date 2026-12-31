# Engineering Handoff Pack v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

## Confirmed Routing & Topology
- Portal & dashboard: `https://leadspulse.uk` (`/main`)
- Campaigns: `https://campaign.leadspulse.uk` (`127.0.0.1:9000`, shared `.leadspulse.uk` cookie scope, Nginx `auth_request`).
- Database: Single PostgreSQL 17 instance / application DB (`leadpulse_uk`); Listmonk uses isolated schema `listmonk` and least-privilege role; no second database, `listmonk-db` container, or persistent staging/dev DB.
- PM2 contract: Reconcile process names, script paths, and memory caps against verified built artifacts before cutover.
