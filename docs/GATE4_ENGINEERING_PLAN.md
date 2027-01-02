# Gate 4 — Scrubbing, Verification & Enrichment

**Track:** `feat/gate4-scrubbing-enrichment`  
**Authority:** `LEADPULSE_SOURCE_OF_TRUTH.md`, then the v2.2 technical specification and handoff pack.  
**Status:** IN PROGRESS — engineering plan and dependency boundary established.

## Objective

Process extracted email candidates through deterministic local scrubbing, DNS verification, optional SMTP verification, and self-hosted enrichment. Keep the worker independently testable while Gate 3 builds the extraction producer.

## Scope and execution order

1. Normalize email addresses and validate syntax.
2. Reject configured disposable domains, trap prefixes, and role-based addresses according to admin policy.
3. Resolve domain MX records using Node.js `dns/promises`; classify missing MX, DNS timeout, and temporary DNS failure separately.
4. Run Reacher only when enabled. Treat SMTP greylisting, blocked outbound TCP/25, and timeouts as inconclusive—not as proof that an address is invalid. Preserve a graceful fallback path.
5. Enrich eligible leads using self-hosted SearXNG and the smolagents FastAPI service. Search exact email first; use domain/company context only as a bounded fallback.
6. Deduplicate company-profile lookups by normalized domain. Bypass company-level enrichment for free-webmail domains.
7. Persist explicit processing outcomes, retry metadata, and enrichment fields without logging raw PII or secrets.

## Runtime configuration

Read the following values from the singleton `system_settings` record; do not hardcode operational ceilings:

- `enrichment_concurrency`
- `enrichment_min_delay_seconds`
- `enrichment_max_jitter_seconds`
- `enrichment_daily_request_cap` (`0` means unlimited only when explicitly configured by an administrator)
- `enrichment_searxng_engines`
- `enrichment_retry_limit`
- `enrichment_timeout_seconds`

Use the configured OpenAI-compatible LLM endpoint/model/key. No provider or model is hardcoded. Secrets remain encrypted at rest and are never returned by settings APIs.

## Service contracts

- SearXNG: internal JSON search endpoint from the approved handoff contract.
- smolagents: internal authenticated `POST /enrich`; request carries email, domain, company context, engines, and timeout; response fields are confidence-scored enrichment attributes.
- Reacher: internal `/v0/check_email` endpoint when enabled. Keep internal traffic out of external proxies with `NO_PROXY`.
- All sidecars remain loopback/private-network only. Enforce request timeouts, bounded response sizes, daily caps, and structured redacted errors.

## Data and dependency boundaries

- Gate 4 consumes the Gate 3 extracted-email output contract; it does not crawl websites or parse source documents.
- Gate 4 writes only to LeadPulse-owned PostgreSQL application storage.
- Do not alter the external source database.
- Do not create a persistent staging/development database.
- Do not create or apply production migrations in this track until the consolidated schema contract is the authoritative merged baseline and its unresolved field decisions are closed.
- Preserve the approved email identity rule and all schema constraints from the merged source of truth; do not infer uniqueness or column types from conflicting PDF DDL fragments.
- Worker claims must be atomic, bounded, retryable, and safe under concurrent workers. Reuse the approved PostgreSQL lease/DLQ approach; do not introduce Redis/BullMQ absent evidence that SQL leases are insufficient.

## Parallel delivery plan

**G4-A — Pure scrubbing and classification**
- Implement normalization, syntax checks, disposable-domain and role/trap-prefix policy.
- Unit tests for malformed, mixed-case, internationalized, disposable, role-based, and allowed addresses.
- Deterministic and side-effect free.

**G4-B — DNS and optional SMTP verification**
- MX classification with timeout and temporary-failure handling.
- Reacher adapter behind configuration; no SMTP dispatch from LeadPulse.
- Tests for MX present/absent, DNS timeout, greylisting/inconclusive, TCP/25 blocked, and disabled Reacher.

**G4-C — Enrichment adapter**
- Exact-email-first SearXNG query strategy, bounded fallback, domain deduplication, free-webmail bypass.
- Authenticated smolagents client with timeout, response-size, quota, retry, and redaction controls.
- Tests with mocked internal services; no external provider calls in CI.

**G4-D — Worker integration**
- Lease and process extracted candidates, persist statuses and enrichment, recover expired leases, and enforce configured concurrency/pacing/caps.
- Integrate only against the merged Gate 3 extraction contract and approved consolidated schema.
- PostgreSQL integration tests use only disposable runner-scoped CI PostgreSQL.

**G4-E — Runtime readiness**
- Verify SearXNG, smolagents, Reacher (enabled for the single-VPS MVP when outbound policy permits), loopback binding, `NO_PROXY`, memory budgets, and outbound TCP/25 capability.
- No production sidecar startup or configuration change in this PR.

## Acceptance criteria

- [ ] Scrubbing decisions are deterministic, configurable, and unit-tested.
- [ ] DNS verification distinguishes invalid, valid, and inconclusive outcomes.
- [ ] Reacher is optional/configurable and failures never incorrectly invalidate an address.
- [ ] Enrichment uses exact-email-first lookup, domain deduplication, and free-webmail bypass.
- [ ] LLM provider/model are admin-specified; no hardcoded provider/model.
- [ ] Concurrency, delay/jitter, daily cap, engines, retry limit, and timeout are read dynamically from settings.
- [ ] Worker claims are atomic; retries/backoff and expired-lease recovery are tested.
- [ ] Secrets and raw PII are absent from logs and API responses.
- [ ] Unit tests, typecheck, production build, migration integrity, and disposable-PostgreSQL integration checks pass.
- [ ] Gate 3 handoff contract and consolidated schema are verified before worker integration.
- [ ] No production database, server, sidecar, or deployment changes occur in this engineering track.

## Explicit blockers

1. Gate 3 has not yet delivered a verified extraction output contract on the current main baseline.
2. The consolidated PostgreSQL schema reconciliation is still under review; no Gate 4 migration may be authored against conflicting DDL.
3. Runtime Reacher readiness depends on VPS outbound TCP/25 and sidecar verification; this is not assumed from documentation.

## Status update rule

Update `docs/IMPLEMENTATION_STATUS.md` only with PR/commit and test evidence. Do not mark a component VERIFIED based solely on code presence.
