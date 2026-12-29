# Engineering Handoff Pack v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

**PostgreSQL reconciliation:** See [`docs/POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md`](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md) for CTO-confirmed email/seed uniqueness and configurable enrichment pacing. Listmonk must share the single persistent `leadpulse_uk` database; prove compatibility before migrations.

## Confirmed Routing & Topology
- Portal & dashboard: `https://leadpulse.uk` (`/main`)
- Campaigns: `https://campaigns.leadpulse.uk` (`127.0.0.1:9000`, shared `.leadpulse.uk` cookie scope, Nginx `auth_request`).
- Database: Single PostgreSQL 17 instance / application DB (`leadpulse_uk`); no `listmonk-db` container or persistent staging/dev DB.
- PM2 contract: Reconcile process names, script paths, and memory caps against verified built artifacts before cutover.
