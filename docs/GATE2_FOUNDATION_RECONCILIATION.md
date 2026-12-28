# Gate 2 foundation — joint review and reconciliation

**Status:** Draft review package; no production activation.
**Source branches:** PR #9 admin/LLM settings → PR #10 dual-engine source connector → PR #11 local discovery schema → PR #12 source indexing and leases.
**Consolidated head baseline:** PR #12 commit `292b6e4dc981b3615f826f0c434a74871e1372fa`.
**Prerequisite:** PR #16 CI lockfile hygiene and migration controls. PR #16 is verified green but remains unmerged.
**Production boundary:** Gate 1 ON HOLD; no production host, database, source system, DNS, Nginx, TLS or Listmonk changes.

## Reconciliation decisions applied

1. PR #9–#12 are represented as one dependent feature stack, not four independently mergeable slices. This branch is based on PR #12, whose history contains the prior PRs.
2. PR #11's statement that Gate 1 was accepted is removed. The implementation status now records Gate 1 as ON HOLD with DNS/TLS, Nginx `auth_request`, PostgreSQL role isolation and Listmonk SSO evidence outstanding.
3. The #12 version of migration 006 is retained because it guards the `chk_discovery_website_mode` constraint against duplicate application. The earlier unguarded #11 version is not retained.
4. The feature-branch CI trigger added in PR #12 is removed; the consolidated PR targets `main`, and its CI runs on pull requests targeting `main`.
5. PostgreSQL integration tests are serialized. Multiple test files apply shared idempotent migrations against one disposable CI database; serialization avoids concurrent DDL/migration races.
6. LLM configuration now requires HTTPS at save time, matching the transport implementation. Address filtering now rejects private, loopback, link-local, mapped, NAT64, transition and special-purpose IPv4/IPv6 ranges. Unit tests cover representative blocked and globally routable addresses.
7. A PostgreSQL source-indexer integration test creates an ephemeral source schema and a dedicated SELECT-only role, proves DML is denied, checks bounded cursor pagination, duplicate replay handling and unchanged source rows. It runs only against disposable CI PostgreSQL.

## Review findings still open before Gate 2 acceptance

### Source connector destination policy — CTO decision required

The current source connector test and indexer use an administrator-supplied database host. Unlike the LLM provider client, the source DB connector does not yet enforce a destination IP/hostname policy or pin DNS resolution to prevent rebinding. A malicious or compromised admin session could use it to probe internal services.

Before enabling source connection, decide whether source DBs may be:
- public DNS/IP endpoints only; or
- explicitly approved private-network endpoints through a server-side allowlist.

Until that policy is implemented and tested, do not run the live source connection test or indexer. Use a dedicated database account with SELECT-only privileges; read-only transactions are defense in depth, not a replacement for database grants.

### Remaining Gate 2 scope

The current branch establishes settings, source ID indexing and local record leases. It does not complete:
- website-first seed extraction/insertion and canonical root-origin deduplication;
- suppression-first claim/seed processing;
- query-rule evaluation, dry-run preview, request caps and spend pause;
- keyword and bulk URL fallback scheduling;
- worker scheduling, admin UI telemetry, full retry/dead-letter and crash recovery behavior.

These remain separate Gate 2 implementation items. Crawlee work remains deferred until this foundation is reviewed and accepted.

## Merge order and release boundary

1. Review and merge PR #16 only when the CTO decides; merging to `main` triggers the normal production deployment.
2. Rebase this consolidated Gate 2 branch onto the then-current `main` after PR #16 is merged and rerun all checks.
3. Keep original PRs #9–#12 open/unmerged until the consolidated branch is accepted; close them only after CTO direction to avoid losing review history.
4. No production migration or source scan is included in this PR. The migration runner's CI coverage is separate in PR #16.
5. Gate 1 remains ON HOLD. This Gate 2 branch is not permission to bypass Gate 1 production prerequisites.
