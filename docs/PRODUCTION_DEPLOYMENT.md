# Production Deployment Runbook (Subdomain Routing)

## Routing & Ingress
- Public hosts: `https://leadpulse.uk` (landing & `/main` dashboard) and `https://campaigns.leadpulse.uk` (Listmonk campaign UI).
- Cookie scope: `.leadpulse.uk` (`HttpOnly`, `SameSite=Lax`, `Secure`).
- Nginx (`auth_request` on `campaigns.leadpulse.uk`) is the sole public HTTPS ingress (ports 80/443).

## Database & Runtime Boundaries
- Single PostgreSQL 17 instance and persistent application database (`leadpulse_uk` per audit; no separate `listmonk-db` container/volume or persistent staging/dev DB).
- Application roots: `/opt/leadpulse` and `/opt/campaign-engine`.
- CI integration tests may only use an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).
- Merging an approved PR to `main` triggers production deployment; no separate deployment approval.
