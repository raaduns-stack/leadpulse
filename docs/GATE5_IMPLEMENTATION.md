# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** IN PROGRESS — original Gate 5 controls are implemented; CTO-approved dual-source subscriber workers are being added in the current implementation branch.

## Delivered
- Authenticated Leads Explorer with parameterized status/keyword filters and bounded pagination.
- CSV export restricted to valid/enriched, non-suppressed records; RFC 4180 quoting, CRLF, deterministic columns and spreadsheet formula neutralization.
- Admin/operator suppression by normalized email or domain, transactional updates, audit history and case-insensitive suppression matching.
- Forward-only migration 014 adds the suppressed lead state, suppression audit records, actor/timestamps, worker-proof status preservation and per-lead/list sync idempotency/lease records.
- New extracted leads matching an existing suppression are inserted directly as suppressed; workers cannot revive a suppressed lead.
- Listmonk list discovery and selected-list segment push. Existing subscribers are patched without replacing other list memberships; disabled, blocklisted or unsubscribed recipients are not re-subscribed.
- Suppression is propagated to Listmonk blocklist; propagation failures are recorded in the suppression audit.
- Leads Explorer navigation added to the authenticated dashboard.

## Production integration observation
The configured Listmonk API responds successfully, but currently contains zero active lists and zero subscribers. The UI reports that a destination list must be created in the Campaigns workspace before a real segment can be pushed. No list was invented or created by this implementation.

## Verification
- Unit tests cover CSV safety and Listmonk API create/update/list/suppression behavior.
- Full unit suite, TypeScript typecheck and Next.js production build run on the implementation branch.
- CI PostgreSQL migration/integration tests use the ephemeral runner database only.
- Production migration 014 is applied by the existing automatic deployment workflow after the existing LeadPulse public-schema backup.

## Data boundaries
- Existing production PostgreSQL application database only.
- No staging/development database and no new persistent database.
- No source dataset writes.
- No live subscriber push until an active destination list is available.

## CTO-approved dual-source subscriber sync (2027-01-01)

Two independent workers are being implemented; they do not share source cursors, quota counters, retry state, or execution loops.

| Worker | Source | Daily successful sync quota | Batch |
|---|---|---:|---:|
| Remote subscriber sync | Configured external source connector (MariaDB or PostgreSQL) | 1,000 | 100 |
| Local subscriber sync | `extracted_emails` with status `valid` or `enriched` | 2,500 | 100 |

Both workers:
- Use durable source-specific sync ledger rows and idempotent Listmonk email upserts.
- Check email/domain suppression before subscriber changes.
- Assign eligible subscribers to General and their normalized country list when country is available; create missing lists on demand.
- Do not reactivate disabled/blocklisted subscribers or re-subscribe to an unsubscribed target list.
- Retry transient failures with bounded exponential backoff and dead-letter handling.
- Read daily quotas and batch size from `system_settings`; zero quota means unlimited.

The remote worker reads the configured source table only; it does not mutate the source database. The local worker reads only eligible `extracted_emails` records. The quota counts successful source-record syncs, not API attempts.
