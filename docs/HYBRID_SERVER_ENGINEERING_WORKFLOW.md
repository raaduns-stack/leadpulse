# LeadPulse Hybrid Server Engineering Workflow

**Authority:** CTO-approved operating model, 2026-12-30. This document supersedes conflicting development-workflow instructions in older project notes. Product, security, database and architecture contracts remain in force unless the CTO explicitly changes them.

## Working locations

| Purpose | URL / path |
|---|---|
| Production site | `https://leadpulse.uk` |
| Staging site | `https://staging.leadspulse.uk` |
| Campaign site | `https://campaign.leadspulse.uk` |
| LeadPulse server working tree | `/opt/leadpulse/worktree` |
| LeadPulse immutable releases | `/opt/leadpulse/releases/<commit-sha>` |
| Active LeadPulse release | `/opt/leadpulse/current` |
| Campaign Engine root | `/opt/campaign-engine` |
| Production FastPanel root | `/var/www/leadpulse_u_usr/data/www/leadspulse.uk` |
| Staging FastPanel root | `/var/www/leadpulse_u_usr/data/www/leadspulse.uk/staging` |
| Campaign FastPanel root | `/var/www/leadpulse_u_usr/data/www/leadspulse.uk/campaign` |

FastPanel roots are managed webroots, not application development directories. Preserve FastPanel vhosts and ownership. Do not deploy source trees or dependency folders into webroots unless the component's deployment contract explicitly requires static files there.

## Standard engineering loop

1. Read `LEADPULSE_SOURCE_OF_TRUTH.md`, `AGENT_INSTRUCTIONS.md` and relevant specifications.
2. Inspect the current server working tree, Git branch/status, runtime, dependencies, disk and service state.
3. Implement and debug in `/opt/leadpulse/worktree` or the relevant component working directory. Do not edit `/opt/leadpulse/current` or an immutable release in place.
4. Install dependencies directly on the production server in the working tree using the committed lockfile and documented package manager. Keep secrets in protected server-side environment files, never in Git.
5. Run relevant unit/integration tests, typecheck, build and targeted service/HTTP checks. Tests must not use production data or write to the production database.
6. Commit and push to a GitHub feature branch. Open a PR for review. Do not push directly to `main`.
7. An approved PR merged into `main` triggers production deployment immediately; no separate deployment approval is required.
8. Deploy the merged commit as an immutable release, perform health checks, and retain a known-good rollback target. Reconcile any emergency server-side change into GitHub immediately.

## Environment and database rules

- There is exactly one persistent application database: the production PostgreSQL database. No persistent staging or development database may be created or used.
- CI may use disposable runner-scoped PostgreSQL services. They must not use production credentials or production data.
- Staging is a FastPanel website/root only; it does not imply a staging database.
- Production migrations remain controlled: inspect SQL and current ledger, take and verify a backup, use the migration runner, and verify schema/ledger after application. Obtain CTO authorization for production schema/role/grant/extension changes where required by the source-of-truth escalation rules.
- Never run migration tests or destructive experiments against production.

## Safety and deployment boundaries

- Do not use FastPanel webroots as build/dependency workspaces.
- Do not alter Nginx/FASTPANEL vhosts, DNS, public exposure, unrelated hosted sites, mail services or shared infrastructure without explicit CTO approval.
- Keep app and sidecar ports private/loopback; Nginx remains the public ingress.
- Never report a build, deployment, migration or health check as successful without actual command and endpoint evidence.
- If build, migration or health checks fail, stop rollout and restore the last known-good release safely.
