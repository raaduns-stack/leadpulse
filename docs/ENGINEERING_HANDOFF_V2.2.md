# Engineering Handoff Pack v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

**PostgreSQL reconciliation:** See [`docs/POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md`](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md) for CTO-confirmed email/seed uniqueness and configurable enrichment pacing. Listmonk must share the single persistent `leadpulse_uk` database; prove compatibility before migrations.

## Confirmed Routing & Topology
- Landing portal: `https://leadpulse.uk/`
- Main dashboard: `https://leadpulse.uk/main`
- Campaigns: `https://leadpulse.uk/campaigns` (`127.0.0.1:9000`, same-domain path proxy with central authentication).
- Database: One PostgreSQL 17 instance and one persistent application DB (`leadpulse_uk`) shared by LeadPulse and Listmonk; prove compatibility before migrations; no second logical DB or persistent staging/dev DB.
- PM2 contract: Reconcile process names, script paths, and memory caps against verified built artifacts before cutover.
