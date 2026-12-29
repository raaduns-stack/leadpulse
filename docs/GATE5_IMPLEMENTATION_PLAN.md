# Gate 5 — Filtering, Export, Suppression & Listmonk Push

**Status:** Parallel engineering track started  
**Branch:** `feat/gate5-leads-export-listmonk`  
**Base:** `main`  
**Authority:** LeadPulse Engineering Specification v2.2, Gate 5; CTO-approved source-of-truth and PostgreSQL decisions.

## Objective

Deliver the Leads Explorer workflow for filtering lead records, exporting eligible leads as CSV, enforcing POPIA suppression, and idempotently synchronizing selected segments to Listmonk.

This track may proceed independently of Gate 4 by implementing against explicit service contracts and deterministic fixtures. Production acceptance requires verified Gate 4 lead records and end-to-end integration.

## Scope

1. Leads Explorer: authenticated, paginated lead listing with status and keyword filters.
2. CSV export: server-side generation, bounded queries, safe CSV escaping, stable headers, and export restricted to eligible records.
3. Suppression: exclude records matching suppressed normalized email addresses or domains from both export and Listmonk synchronization. Apply the suppression check at query time and again immediately before the external push.
4. Listmonk: use its supported HTTP API; synchronize selected segments with deterministic idempotency/upsert behavior. Do not create a second persistent application database.
5. Auditability: record synchronization batch outcome, counts, timestamps, and sanitized failure details without logging raw secrets or unnecessary PII.
6. Tests: unit, API/integration, suppression edge cases, CSV injection/escaping, pagination, retry/idempotency, and mocked Listmonk contract coverage.

## Architecture and invariants

- The approved production PostgreSQL database remains the only persistent application database. CI may use disposable PostgreSQL services only.
- Do not create or use a staging/development application database.
- Do not apply production migrations or modify production data as part of this branch.
- Follow the consolidated PostgreSQL schema contract and existing migration conventions; do not invent or silently resolve schema conflicts.
- Reuse the repository's authentication, authorization, database, validation, and logging primitives.
- Never trust client-supplied lead eligibility or suppression state.
- Normalize email addresses and domains consistently with the canonical suppression contract.
- Suppression is fail-closed: if the authoritative suppression check cannot complete, export/push must not proceed.
- Listmonk credentials remain server-side and encrypted/secret-managed using the existing project mechanism.
- Listmonk operations must be bounded, retry-safe, and observable. A retry must not create duplicate subscribers or duplicate segment membership.
- No campaign dispatch or sender-relay behavior is included; those belong to Gate 6.

## Delivery sequence

### G5.0 — Repository and contract audit
Identify the canonical lead tables/fields, suppression schema, authentication conventions, migration numbering, and Listmonk API/version/configuration. Record any unresolved contract dependency rather than guessing.

### G5.1 — Leads Explorer API and UI
Implement authenticated filtering and pagination using the canonical lead schema. Add tests for authorization, filter composition, and stable pagination.

### G5.2 — CSV export
Implement server-side CSV export with bounded result handling, correct quoting/escaping, spreadsheet-formula injection mitigation, and suppression enforcement.

### G5.3 — Suppression enforcement
Centralize eligibility checks and enforce them for list queries, exports, and immediately before Listmonk synchronization. Add negative tests for email and domain suppression and fail-closed behavior.

### G5.4 — Listmonk synchronization
Implement a server-side API client, deterministic subscriber mapping, idempotent upsert/segment synchronization, bounded retries, and sanitized sync audit records. Use mocked Listmonk responses until the pinned production Listmonk contract is verified.

### G5.5 — Acceptance
Run formatting/lint checks where configured, TypeScript typecheck, unit tests, integration tests, production build, migration integrity checks, and end-to-end tests against fixtures plus a mocked Listmonk API. Verify no production database or deployment changes occurred.

## Acceptance criteria

- Authenticated users can filter leads by status and keyword with pagination.
- Unauthenticated requests are rejected; authorization follows existing project policy.
- CSV contains only eligible, non-suppressed leads and is correctly escaped.
- Email and domain suppression are enforced for both export and synchronization.
- Suppression lookup failures block the operation.
- Repeated Listmonk synchronization is idempotent and retry-safe.
- API credentials and sensitive values never appear in responses or logs.
- All tests pass and implementation is compatible with Gate 4's canonical lead contract.
- No production migration, production data mutation, or deployment is performed by this track.

## Explicit dependencies / unresolved items

- Gate 4 must supply the final lead table, canonical status values, and field mapping before final integration.
- The pinned Listmonk version, API authentication method, subscriber upsert behavior, and segment/list membership semantics must be verified from the deployed configuration or source-of-truth documents before live integration.
- Existing schema contract and migration history must be inspected before authoring any migration. No schema design is inferred by this plan.

## Change control

This is a parallel implementation branch. It does not change Gate 4 status, authorize production database changes, or authorize deployment. An approved PR merged into `main` triggers production deployment immediately under the project deployment rule.
