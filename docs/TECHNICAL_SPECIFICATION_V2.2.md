# Technical Specification v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

**PostgreSQL reconciliation:** See [`docs/POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md`](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md) for CTO-confirmed email/seed uniqueness and configurable enrichment pacing. Listmonk must share the single persistent `leadpulse_uk` database; prove compatibility before migrations.

## Confirmed Routing Contract
- Primary domain: `https://leadpulse.uk` (landing & `/main` dashboard).
- Campaign centre: `https://leadpulse.uk/campaigns` (Listmonk on `127.0.0.1:9000`, same-domain path proxy with central authentication).
- Same-origin session: cookie domain, path and attributes must be verified against the implementation; do not require a parent-domain cookie for a Campaigns subdomain.

## Pipeline & Enrichment Summary
- Read-only discovery source: `trustedg_alpha-marketing-saas.clients` with bucketed `FOR UPDATE SKIP LOCKED` leases.
- Extraction: Crawlee (`CheerioCrawler`) + `worker_threads` (PDF/XLSX/CSV up to 15 MB) with SSRF defenses.
- Enrichment: SearXNG (`127.0.0.1:8080`) + `smolagents` (`127.0.0.1:8090/enrich`) with domain deduplication, free-webmail bypass, exact-email-first lookup, and `NO_PROXY` loopback protection.
- Campaign & relay: Listmonk sync + multi-sender relay (`custom_smtp`, `google_apps_script`) with rolling 24h quotas and transactional pre-send suppression.
