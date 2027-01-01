# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** IN PROGRESS — dual-source subscriber workers implemented on `feat/gate5-dual-listmonk-sync-workers`; CI and production verification pending.

## Delivered
- Authenticated Leads Explorer with parameterized status/keyword filters and bounded pagination.
- CSV export restricted to valid/enriched, non-suppressed records; RFC 4180 quoting, CRLF, deterministic columns and spreadsheet formula neutralization.
- Admin/operator suppression by normalized email or domain, transactional updates, audit history and case-insensitive suppression matching.
- Forward-only migration 014 adds the suppressed lead state, suppression audit records, actor/timestamps, worker-proof status preservation and per-lead/list sync idempotency/lease records.
- New extracted leads matching an existing suppression are inserted directly as suppressed; workers cannot revive a suppressed lead.
- Existing manual Listmonk segment push remains available. Existing subscribers are patched without replacing other list memberships; disabled, blocklisted or unsubscribed recipients are not re-subscribed.
- Two independent background workers: Remote MariaDB → Listmonk (2,000 successful source records/day) and local `extracted_emails` → Listmonk (2,500/day), each reading batches of 100.
- Separate remote/local sync ledgers, daily usage counters, idempotency keys, advisory locks, bounded retries, leases and dead-letter states.
- Both workers check email/domain suppression before dispatch and assign every eligible subscriber to `General` plus the normalized country list. Missing private lists are created automatically through the Listmonk API; country aliases and ISO-2 codes are normalized before list lookup.
- Remote worker reads the configured MySQL/PostgreSQL source connector using `source_field_mapping`, verified TLS and the existing public-destination/allowlist checks. It does not write to the remote source dataset.
- Local worker selects only `valid`/`enriched` `extracted_emails`; country is taken from the associated internal client record or keyword campaign country code.
- Suppression is propagated to Listmonk blocklist; propagation failures are recorded in the suppression audit.
- Leads Explorer navigation added to the authenticated dashboard.

## Production integration observation
The earlier Gate 5 baseline observed zero active Listmonk lists and subscribers. The dual-source workers now ensure the required private `General` and country lists exist before subscriber upsert; live production state remains unverified until deployment.

## Verification
- Unit tests cover CSV safety and Listmonk API create/update/list/suppression behavior.
- CI runs the full unit suite, TypeScript typecheck and Next.js production build on the implementation branch.
- CI PostgreSQL migration/integration tests use the ephemeral runner database only.
- Production migrations 014 and 017 are applied by the existing automatic deployment workflow after the existing LeadPulse public-schema backup.

## Data boundaries
- Existing production PostgreSQL application database only.
- No staging/development database and no new persistent database.
- No source dataset writes.
- Subscriber workers are registered in PM2 but require a successfully applied migration, configured Listmonk API and source connector before they can sync. Production subscriber counts and worker health must be verified after deployment.
- Worker lock ownership uses a dedicated PostgreSQL session for advisory-lock acquisition/release. The remote worker retains its source-ID high-water cursor after reaching the end of the table, avoiding repeated full-source rescans; newly appended higher IDs remain discoverable.


## Admin-managed junk blacklists — CTO decision, 2027-01-01

- Separate admin-managed email-prefix and domain pattern tables, with reason, active state, creator and timestamps.
- Leads Explorer provides one-click blacklist-prefix and blacklist-domain actions on each lead row, plus independent management tables.
- Prefix patterns apply to the email local part across all domains. Domain and prefix patterns support case-insensitive `*` and `?` wildcards.
- The `.gov` shortcut matches `company.gov`, `company.gov.uk`, `company.gov.ca` and other country suffix variants, while respecting domain-label boundaries.
- Creating a rule immediately marks existing matching non-suppressed local leads as `junk`; future local leads are checked before verification/enrichment and before Listmonk sync. External source records are never mutated; remote Listmonk sync skips matching records and stores the blacklist reason.
- Disabling/deleting a rule does not restore previously junked leads. Suppression status takes precedence and is preserved.
- Migration: `018_admin_junk_blacklists.sql`. API: `/api/blacklists`. Shared matcher: `src/services/leadBlacklist.ts`.
