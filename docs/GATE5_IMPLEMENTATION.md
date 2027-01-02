# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** IMPLEMENTED — production release and runtime checks verified on 2027-01-02. End-to-end subscriber movement from both source datasets remains to be evidenced before Gate 5 can be marked fully VERIFIED.

## Delivered
- Authenticated Leads Explorer with parameterized status/keyword filters and bounded pagination.
- CSV export restricted to valid/enriched, non-suppressed records; RFC 4180 quoting, CRLF, deterministic columns and spreadsheet formula neutralization.
- Admin/operator suppression by normalized email or domain, transactional updates, audit history and case-insensitive suppression matching.
- Forward-only migration 014 adds the suppressed lead state, suppression audit records, actor/timestamps, worker-proof status preservation and per-lead/list sync idempotency/lease records.
- New extracted leads matching an existing suppression are inserted directly as suppressed; workers cannot revive a suppressed lead.
- Existing manual Listmonk segment push remains available. Existing subscribers are patched without replacing other list memberships; disabled, blocklisted or unsubscribed recipients are not re-subscribed.
- Two independent background workers: Remote MariaDB/PostgreSQL → Listmonk (2,000 successful source records/day) and local `extracted_emails` → Listmonk (2,500/day), each reading batches of 100.
- Separate remote/local sync ledgers, daily usage counters, idempotency keys, advisory locks, bounded retries, leases and dead-letter states.
- Both workers check email/domain suppression before dispatch and assign every eligible subscriber to `General` plus the normalized country list. Missing private lists are created automatically through the Listmonk API; country aliases and ISO-2 codes are normalized before list lookup.
- Remote worker reads the configured MySQL/PostgreSQL source connector using `source_field_mapping`, verified TLS and the existing public-destination/allowlist checks. It does not write to the remote source dataset.
- Local worker selects only `valid`/`enriched` `extracted_emails`; country is taken from the associated internal client record or keyword campaign country code.
- Suppression is propagated to Listmonk blocklist; propagation failures are recorded in the suppression audit.
- Leads Explorer navigation added to the authenticated dashboard.

## Production deployment and verification — 2027-01-02

**Source of truth:** GitHub `main`, commit `ee2996935aa3431b16d200531500db2a532166ca`.

- Production active release `/opt/leadpulse/current` resolves to the same commit as `origin/main`.
- Production migration integrity check passed: 20 recorded migrations verified, zero pending, and no checksum drift detected.
- Both PM2 processes, `listmonk-local-sync` and `listmonk-remote-sync`, were online after verification; PM2 process state was saved.
- Application unit suite passed: 89 tests, zero failures.
- TypeScript typecheck passed.
- Main and campaign public HTTPS endpoints returned HTTP 200; local dashboard and Listmonk endpoints also returned HTTP 200.
- Worker lock ownership was corrected to acquire/release each session advisory lock through the same dedicated PostgreSQL client.
- Remote worker cursor recovery retains the source-ID high-water mark at end-of-source, avoiding repeated full-source rescans while allowing newly appended higher IDs to be discovered.
- No production migration was pending or applied during this verification run. No production database schema/data changes were made during the verification run.

## Remaining evidence required for VERIFIED

- Confirm both source connectors are configured and healthy without exposing credentials.
- Verify a controlled, eligible record from each source is processed into the expected Listmonk subscriber/list membership, respecting suppression and existing subscriber state.
- Record the resulting source-specific sync ledger outcomes and daily quota usage, without exposing subscriber PII.
- Confirm the two workers continue operating without crash loops or unresolved application errors.

Do not infer successful subscriber delivery solely from PM2 process status. Until the above source-to-Listmonk evidence is recorded, the implementation is deployed but the full live sync path remains unverified.

## Data boundaries
- Existing production PostgreSQL application database only.
- No staging/development database and no new persistent database.
- No source dataset writes.
- Both workers are independent in execution, locking, ledgers, retries and daily quota accounting; shared Listmonk/country/suppression utilities are common.
- Worker lock ownership uses a dedicated PostgreSQL session for advisory-lock acquisition/release.
- The remote worker retains its source-ID high-water cursor after reaching the end of the table; newly appended higher IDs remain discoverable.

## Admin-managed junk blacklists — CTO decision, 2027-01-01

- Separate admin-managed email-prefix and domain pattern tables, with reason, active state, creator and timestamps.
- Leads Explorer provides one-click blacklist-prefix and blacklist-domain actions on each lead row, plus independent management tables.
- Prefix patterns apply to the email local part across all domains. Domain and prefix patterns support case-insensitive `*` and `?` wildcards.
- The `.gov` shortcut matches `company.gov`, `company.gov.uk`, `company.gov.ca` and other country suffix variants, while respecting domain-label boundaries.
- Creating a rule immediately marks existing matching non-suppressed local leads as `junk`; future local leads are checked before verification/enrichment and before Listmonk sync. External source records are never mutated; remote Listmonk sync skips matching records and stores the blacklist reason.
- Disabling/deleting a rule does not restore previously junked leads. Suppression status takes precedence and is preserved.
- Migration: `018_admin_junk_blacklists.sql`. API: `/api/blacklists`. Shared matcher: `src/services/leadBlacklist.ts`.
