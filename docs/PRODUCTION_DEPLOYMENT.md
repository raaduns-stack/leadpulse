# LeadPulse Hybrid Server Engineering & Production Deployment Runbook

## Engineering workflow

- Primary server-side working tree: `/opt/leadpulse/worktree`. Keep immutable release directories under `/opt/leadpulse/releases/`; `/opt/leadpulse/current` is the active release and is not a development directory.
- Campaign Engine working root: `/opt/campaign-engine` (create only when the component is provisioned).
- Install project dependencies on the production server in the relevant working tree, using the project lockfile (`npm ci` or the component's documented equivalent). Do not install dependencies into FastPanel document roots.
- Develop, debug and verify on the server working tree. Commit and push changes to a GitHub feature branch; open a PR and merge approved changes to `main`. Do not push directly to `main`.
- A merge to `main` triggers production deployment automatically. Deploy an immutable release from the merged commit, run health checks and retain rollback capability. Do not edit the live release in place.
- Staging is the FastPanel site `https://staging.leadspulse.uk` at `/var/www/leadspulse_u_usr/data/www/leadspulse.uk/staging`; it is a webroot, not a separate database or a substitute for the server working tree.
- Production FastPanel root: `/var/www/leadspulse_u_usr/data/www/leadspulse.uk`. Campaign FastPanel root: `/var/www/leadspulse_u_usr/data/www/leadspulse.uk/campaign`. Preserve FastPanel-managed vhosts; do not replace their configuration.
- Use the single persistent production PostgreSQL database only for application runtime. Tests must not use production data; CI may use ephemeral runner-scoped PostgreSQL.

## Routing & Ingress
- Public hosts: `https://leadpulse.uk` (landing & `/main` dashboard) and `https://campaigns.leadpulse.uk` (Listmonk campaign UI).
- Cookie scope: `.leadpulse.uk` (`HttpOnly`, `SameSite=Lax`, `Secure`).
- Nginx (`auth_request` on `campaigns.leadpulse.uk`) is the sole public HTTPS ingress (ports 80/443).

## Database & Runtime Boundaries
- Single PostgreSQL 17 instance and persistent application database (`leadpulse_uk` per audit; no separate `listmonk-db` container/volume or persistent staging/dev DB).
- Application roots: `/opt/leadpulse` and `/opt/campaign-engine`.
- CI integration tests may only use an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).
- Merging an approved PR to `main` triggers production deployment; no separate deployment approval.
