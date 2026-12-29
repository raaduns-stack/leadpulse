# Production deployment

## Production domain

The approved production-domain target is `leadspulse.uk`. This repository change updates the application session-cookie scope only. It does not register the domain, change public DNS, issue TLS certificates, or alter FASTPANEL/Nginx. The domain must be registered and its authoritative DNS provider confirmed before cutover.

Target public topology after the domain is secured:

- `leadspulse.uk` and `www.leadspulse.uk` resolve to the production VPS.
- FASTPANEL-managed Nginx terminates HTTPS and proxies application requests to `127.0.0.1:3000`.
- A valid certificate covers the apex and `www` hostnames.
- Existing mail-related DNS records are preserved during the DNS migration.

## Deployment workflow

The `Deploy production` workflow runs only after the `CI` workflow completes successfully for a push to `main`. It checks out the exact CI-tested commit SHA; it does not deploy pull-request commits.

### GitHub Actions repository secrets

Configure these secrets before merging a change that should deploy:

- `PRODUCTION_HOST`: production VPS hostname or IP.
- `PRODUCTION_USER`: SSH account that owns/runs the LeadPulse PM2 process and can write under `/opt/leadpulse`.
- `PRODUCTION_SSH_KEY`: private SSH key for that account (never commit it).
- `PRODUCTION_KNOWN_HOSTS`: independently verified SSH host-key line(s) for the production host. Do not generate trust dynamically with `ssh-keyscan` in the workflow.

The account must have Node.js 22+, npm, PM2 and rsync installed. It must be able to create `/opt/leadpulse/releases`, read the existing `/opt/leadpulse/.env`, and manage its own PM2 process. Do not grant broad passwordless sudo merely to satisfy deployment.

## Release behavior

- Transfers the tested commit into `/opt/leadpulse/releases/<commit-sha>`.
- Excludes Git metadata, dependency/build directories and the server-owned `.env`.
- Requires the existing bootstrap `/opt/leadpulse/.env`; it never creates or overwrites secrets.
- Installs locked dependencies, builds Next.js, atomically switches `/opt/leadpulse/current`, reloads the `web-dashboard` PM2 process and checks `http://127.0.0.1:3000/api/health`.
- Restores the previous release if activation or the health check fails.

The repository's current `ecosystem.config.js` defines only the Next.js dashboard process (`web-dashboard`) at `/opt/leadpulse/current`; this does not establish that production has that process or release path deployed. Worker, campaign-engine, Docker, Nginx and PostgreSQL lifecycle changes are deliberately not part of this workflow. Keep deployment target/path claims tied to verified workflow and server evidence.

## Database and infrastructure boundary

This workflow does not run migrations, create databases/roles/schemas, change Nginx/FASTPANEL configuration, or start/stop unrelated services. Production migrations require a separately reviewed and authorized operation against the single production application database.

A successful GitHub Actions deployment is not proof that every product gate is complete; verify the public routes and application behavior after deployment.

## Domain cutover checklist — pending

1. Confirm domain registration and authoritative DNS provider for `leadspulse.uk`.
2. Inventory existing DNS records; preserve MX, SPF, DKIM, DMARC and any verification records.
3. Point apex and `www` web records to the production VPS only after registration is confirmed.
4. Add the domain in FASTPANEL and configure its managed reverse proxy to `127.0.0.1:3000`.
5. Issue and verify TLS for apex and `www`.
6. Verify root, login, setup, protected dashboard and health routes over public HTTPS.
7. Verify session creation, refresh/use, logout and cookie domain on `leadspulse.uk`.
8. Update external callback URLs and any configured tracking/webhook hostnames after inventory.
9. Keep the old hostname untouched until the new domain is live and accepted; do not redirect an unrelated owner's domain.
