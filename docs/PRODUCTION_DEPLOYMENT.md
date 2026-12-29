# Production Deployment Runbook (Same-Domain Path Routing)

## Routing & Ingress
- Public routes: `https://leadpulse.uk/` (landing), `https://leadpulse.uk/main` (dashboard), and `https://leadpulse.uk/campaigns` (Listmonk campaign UI).
- Session: same-origin central authentication; verify cookie scope and attributes against the implementation.
- Nginx is the sole public HTTPS ingress (ports 80/443) and must enforce central authentication on `/campaigns`.

## Database & Runtime Boundaries
- Exactly one PostgreSQL 17 instance and one persistent application database (`leadpulse_uk`) shared by LeadPulse and Listmonk. Prove pinned Listmonk schema/search_path/migration compatibility before migrations; no second logical DB, database container/volume, remote DB, or persistent staging/dev DB.
- Application roots: `/opt/leadpulse` and `/opt/campaign-engine`.
- CI integration tests may only use an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).
- Merging an approved PR to `main` triggers production deployment; no separate deployment approval.
