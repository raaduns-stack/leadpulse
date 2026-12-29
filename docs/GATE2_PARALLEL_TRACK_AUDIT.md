# Gate 2 Parallel Engineering Track — Initial Audit

**Status:** In progress; review-only baseline  
**Parent:** PR #26 — consolidated Gate 2 implementation  
**Branch:** `eng/gate2-security-remediation`  
**Target:** `feat/gate2-consolidated-main`  
**Production impact:** None. No production database, source database, VPS, deployment, DNS, or runtime actions are part of this track.

## Objective

Run Gate 2 security and acceptance remediation in parallel with the separately gated Gate 3 and Gate 4 engineering tracks. Gate 2 remains a prerequisite for merging dependent work. This track does not authorize source indexing or production migrations.

## Confirmed implementation baseline

PR #26 currently includes:

- Admin-managed MySQL/PostgreSQL source connector and encrypted credentials.
- Metadata-only source connection test.
- Provider-neutral OpenAI-compatible LLM settings.
- Local discovery ledger and deterministic 0–1023 bucket assignment.
- Bounded keyset source-ID indexing and local atomic claims/lease recovery.
- Disposable PostgreSQL/MySQL CI service definitions and migration/integration test files.
- Discovery indexing disabled by default, with admin authentication, same-origin validation and explicit request confirmation.

## Initial code-audit findings

### G2-SEC-01 — Private-host allowlist bypasses address-class validation

**File:** `src/sourceNetwork.ts`

The resolver currently allows a hostname when it appears in `SOURCE_DB_ALLOWED_PRIVATE_HOSTS`, even if its DNS answer set contains a mixture of public and prohibited addresses. It then selects the first returned address. The exception therefore applies to the hostname as a whole rather than to a narrowly validated set of intended private endpoints.

**Required remediation:** Define the private-host exception as an exact, operator-controlled endpoint policy. Validate every resolved address against the permitted endpoint policy; reject mixed or unexpected answers. Preserve DNS pinning and TLS hostname verification. Add tests for mixed A/AAAA answers, exact allowlist matches, non-matching names, and prohibited literal IPs.

### G2-SEC-02 — IPv6 special-purpose and transition ranges need a deny-by-default audit

**File:** `src/sourceNetwork.ts`

The current IPv6 classifier broadly accepts addresses in `2000::/3` while explicitly rejecting only selected ranges. That is not a sufficient proof that every accepted address is globally routable and safe for outbound database connections; transition and special-purpose allocations require explicit treatment.

**Required remediation:** Replace the broad prefix test with a documented special-purpose range policy. Add table-driven IPv6 tests covering unspecified, loopback, link-local, ULA, multicast, documentation, benchmarking, ORCHID, Teredo/transition, 6to4 and ordinary global-unicast examples. Prefer false negatives over permitting an unclassified range.

### G2-SEC-03 — Source-indexing integration tests do not prove least-privilege source access

**File:** `test/integration/source-indexing-engines.test.mjs`

The test provisions source fixtures using the same MySQL/PostgreSQL service credentials later used by the indexer. It verifies paging and idempotency, but does not prove that a SELECT-only source principal is sufficient or that writes are denied.

**Required remediation:** Create dedicated fixture source principals with SELECT-only grants. Assert indexing succeeds and attempted source DML is denied. Keep fixture setup/cleanup on a separate privileged test connection. The application-side indexer must remain read-only.

### G2-SEC-04 — Source-indexing tests do not cover network-policy rejection paths

**Files:** `src/sourceNetwork.ts`, `test/unit/source-network.test.mjs`, `test/integration/source-indexing-engines.test.mjs`

The existing integration path uses loopback allowlisting for CI and does not demonstrate rejection of mixed DNS answers, rebinding-sensitive resolution, prohibited IPv4/IPv6 literals, or redirects/proxy-based alternate routing. Database drivers are configured with a vetted IP, but the complete connection behavior needs targeted tests.

**Required remediation:** Add injectable DNS-resolution tests and connection-option assertions. Verify that the configured hostname cannot cause a second unvalidated lookup, that TLS SNI/certificate hostname validation uses the original hostname, and that proxy settings cannot redirect the connection.

## Acceptance work queue

1. Close G2-SEC-01 and G2-SEC-02 with unit tests and a documented address policy.
2. Close G2-SEC-03 with dedicated least-privilege MySQL and PostgreSQL fixture users.
3. Close G2-SEC-04 with deterministic DNS and connection tests.
4. Audit source connector test and metadata introspection paths for the same outbound-network policy.
5. Run migration integrity checks for migrations 004–006 against the authoritative consolidated schema contract.
6. Run full CI: unit tests, TypeScript typecheck, production build, PostgreSQL integration, and MySQL/PostgreSQL source-indexing integration.
7. Review the exact final diff and CI run before requesting Gate 2 acceptance.

## Explicit boundaries

- No production database migration or DDL.
- No production or source-dataset connection/indexing.
- No writes to the source dataset.
- No staging/development persistent database; CI databases are ephemeral job services only.
- No changes to Gate 3/4 implementation branches.
- No merge to `main`, deployment, or runtime enablement.
- Gate 3/4 may continue as parallel engineering tracks, but their merge/activation remains blocked by their documented dependencies and Gate 2 acceptance.

## Decision register

No unresolved architecture decision is silently selected in this audit. Any change to the source-host trust model, schema contract, or production network policy is returned to the CTO for direction before implementation.
