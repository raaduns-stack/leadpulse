# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** IMPLEMENTED — production deployment pending CI/merge; live segment push awaits an active Listmonk destination list.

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
