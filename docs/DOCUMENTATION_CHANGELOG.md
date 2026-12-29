# Documentation Changelog

## 2026-12-29 — CTO schema and routing reconciliation

- Recorded CTO decisions: extracted-email uniqueness is `(email, domain)`; seed uniqueness is `(url, hop_depth)`; enrichment pacing is admin-configurable; sender daily-limit default remains unconfirmed.
- Reaffirmed exactly one persistent PostgreSQL application database (`leadpulse_uk`) shared by LeadPulse and Listmonk.
- Required proof of pinned Listmonk schema/search_path, migration, extension and least-privilege compatibility before any migration work.
- Reconciled public routes to `/`, `/main` and `/campaigns` on `leadpulse.uk`; Campaigns subdomain routing is not the approved MVP route.
- Documentation-only changes. No database connection, schema/role/grant/extension change, migration, production data change, deployment or infrastructure change.
