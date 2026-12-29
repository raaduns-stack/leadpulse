# LeadPulse — Production Deployment Baseline

## Host & OS Baseline
- Canonical domain: `leadspulse.uk` (Campaigns: `campaigns.leadspulse.uk`)
- Audited host: `169.58.178.201` (**Ubuntu 22.04.5 LTS**, FASTPANEL). The v2.2 spec's Ubuntu 24.04 LTS note is a non-binding upstream assumption.
- Protected infrastructure: FASTPANEL, Nginx, Apache, PHP-FPM, Exim, Dovecot, ProFTPD, PostgreSQL, MySQL, Fail2ban, and unrelated hosted sites.

## Database Topology (CTO-Approved)
- Single PostgreSQL 17 instance with **two logical databases**:
  - `leadpulse_uk` (application DB, canonical `DATABASE_URL`)
  - `listmonk` (campaign DB, `CAMPAIGN_DATABASE_URL`)
- Restricted/least-privilege roles per database.
- **Forbidden:** Separate `listmonk-db` PostgreSQL 16 container, `listmonk_pgdata` volume, remote campaign DB, or persistent staging/development DB. CI may use only an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).

## Deployment Rules
- Approved PR merges to `main` trigger production deployment; no manual DB migrations run automatically in CI.
- Reconcile PM2 names, scripts, and memory limits against verified built artifacts before applying ecosystem changes.
