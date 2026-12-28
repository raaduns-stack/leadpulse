# Production deployment

The `Deploy production` workflow runs only after the `CI` workflow completes successfully for a push to `main`. It checks out the exact CI-tested commit SHA; it does not deploy pull-request commits.

## GitHub Actions repository secrets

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

The PM2 definition in `ecosystem.config.js` currently starts only the implemented Next.js dashboard. Worker, campaign-engine, Docker, Nginx and PostgreSQL lifecycle changes are deliberately not part of this workflow.

## Database and infrastructure boundary

This workflow does not run migrations, create databases/roles/schemas, change Nginx/FASTPANEL configuration, or start/stop unrelated services. Production migrations require a separately reviewed and authorized operation against the single production application database.

A successful GitHub Actions deployment is not proof that every product gate is complete; verify the public routes and application behavior after deployment.
