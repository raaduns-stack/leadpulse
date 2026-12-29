# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** PARTIALLY VERIFIED — independent CSV slice complete; integration work blocked by Gate 2/3 and Listmonk contracts  
**Branch:** `feat/gate5-leads-export-suppression`  
**Base:** `main`  
**Production impact:** None. No production database, migration, service, or deployment operation is authorized by this work.

## Authority
Apply the latest CTO decisions and `LEADPULSE_SOURCE_OF_TRUTH.md` first, then `AGENT_INSTRUCTIONS.md`, then the v2.2 technical specification and handoff. Gate 5 must not introduce a competing schema or alter the production database.

## Scope
1. Leads Explorer filtering by verification status and keyword.
2. CSV export of valid, non-suppressed leads.
3. POPIA suppression by selected email and/or domain, with an auditable reason/source/timestamp.
4. Suppression exclusion in every lead listing/export and before any campaign sync.
5. Idempotent segment push to Listmonk, with retry-safe subscriber upserts and a stable idempotency key.
6. Authenticated, role-checked APIs; no raw PII or secrets in logs.

## Existing schema contracts (integration dependencies)
- Gate 2 `suppression_list`: id, nullable email/domain, required reason/source, created_at and updated_at; target check requires email or domain. Case-insensitive lookup indexes exist.
- Gate 3 `extracted_emails`: id, email, domain, source metadata, verification status, enrichment fields, synced_at, and unique sync_idempotency_key; uniqueness is (email, domain).
- Gate 3 currently constrains status to pending, processing, junk, invalid, catch_all, valid, enriched. The POPIA requirement also calls for suppressed. This is a schema-contract mismatch and needs a forward-only migration after Gate 3 integration. Do not edit the Gate 3 migration in place or assume the constraint accepts suppressed.
- Gate 2/3 changes are on unmerged PRs. This branch is based on current main, not stacked on those branches.

## Implementation sequence
### 5.1 Independent work (safe to build now)
- CSV encoder with RFC 4180 quoting, CRLF records, UTF-8 output, deterministic columns, and spreadsheet formula-injection mitigation.
- Unit tests for commas, quotes, newlines, Unicode, empty values, formula-like values, and stable header ordering.
- API/service contract and acceptance tests that do not require production data or credentials.

### 5.2 Integrate after Gate 3/4 schema lands
- Leads Explorer query with parameterized filters, bounded pagination, deterministic ordering, and NOT EXISTS suppression exclusion by normalized email and domain.
- Valid-only export; repeat suppression exclusion in the export query (never rely on UI filtering).
- Suppression mutation in one transaction: validate target, insert/update suppression record, update matching lead records, record audit metadata. Recheck Gate 3 status constraint before setting suppressed.
- Enforce admin/operator roles for suppression mutations; readonly access follows the approved policy.

### 5.3 Listmonk push
- Confirm Listmonk API authentication/configuration source and campaign DB / subscriber-list mapping from the source-of-truth implementation.
- Push only selected eligible valid leads, rechecking suppression immediately before each batch.
- Use Listmonk subscriber upsert semantics and a stable per-recipient/list idempotency key; record sync outcome and retry metadata in LeadPulse-owned state.
- No PostgreSQL sidecar, persistent staging database, or alternate production database. Use the approved PostgreSQL 17 instance and two logical DB topology.
- No live Listmonk push until integration settings and campaign runtime are verified.

## Acceptance evidence
- [ ] Status and keyword filters are parameterized and bounded.
- [ ] Suppressed email and domain records are excluded from lists and CSV exports, regardless of requested status.
- [x] CSV is RFC 4180-compatible and formula-injection safe (PR #33; CI run #131, commit `375c9455b6729c90ebd28c139dc4ef7ff32e20dc`).
- [ ] Suppression is transactional, idempotent, auditable, and blocks future sync.
- [ ] Listmonk push is retry-safe and cannot re-subscribe a suppressed recipient.
- [x] Unit tests, typecheck, build, PostgreSQL integration and migration-integrity CI jobs passed (run #131; security-specific Gate 5 integration checks remain pending).
- [ ] CI integration uses only an ephemeral runner-scoped PostgreSQL service.
- [ ] No production DB changes, live data exports, Listmonk pushes, or deployment during feature development.

## Open integration blockers
1. Gate 3 PR #29 is draft and its status constraint does not include suppressed.
2. Gate 2 PR #28 / #26 are unmerged; suppression_list is not present on current main.
3. Listmonk runtime/API configuration and exact list/segment mapping must be verified before implementing the live push adapter.
4. Migration sequence and schema ownership must be reconciled across Gate 2 and Gate 3 before adding a Gate 5 migration. Never allocate a migration number by assumption.

**Verified increment (2026-12-29):** `src/services/gate5Csv.ts` and `test/unit/gate5-csv.test.mjs` implement RFC 4180 quoting, deterministic columns, CRLF records, null handling, Unicode, and formula-prefix neutralization. GitHub Actions CI run #131 (`52563220542`) passed all three jobs on commit `375c9455b6729c90ebd28c139dc4ef7ff32e20dc`.

**Current delivery boundary:** independent CSV slice implemented and CI-verified. Leads Explorer, suppression persistence/migrations, and Listmonk sync remain blocked pending the contracts and evidence listed above. No production DB reads/writes, migrations, live exports, Listmonk calls, or deployment have occurred.
