# Production Deployment Runbook (Subdomain Routing)

## Routing & Ingress
- Public hosts: `https://leadspulse.uk` (landing & `/main` dashboard) and `https://campaign.leadspulse.uk` (Listmonk campaign UI).
- Cookie scope: `.leadspulse.uk` (`HttpOnly`, `SameSite=Lax`, `Secure`).
- Nginx (`auth_request` on `campaigns.leadspulse.uk`) is the sole public HTTPS ingress (ports 80/443).

## Database & Runtime Boundaries
- Single PostgreSQL 17 instance and persistent application database (`leadpulse_uk`); Listmonk is isolated in schema `listmonk` with a least-privilege role. No second DB/container/volume or persistent staging/dev DB.
- Production migration backups must be full custom-format dumps of `leadpulse_uk`, including both `public` and `listmonk`; verify both schemas are present in the archive before applying migrations.
- Application roots: `/opt/leadpulse` and `/opt/campaign-engine`.
- CI integration tests may only use an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).
- Merging an approved PR to `main` triggers production deployment; no separate deployment approval.
