# Gate 3 Engineering Plan — Crawl, Extraction and SSRF

**Status:** IN PROGRESS — implementation branch only  
**Branch:** `eng/gate-3-crawl-extraction`  
**Base:** `main`  
**CTO decision:** Option A — bounded Node.js `worker_threads` pool  
**Merge gate:** Hold this PR draft/unmerged until Gate 3 implementation, review and CI are complete. Gate 2 is closed at its CTO-approved minimum viable scope; its PR remains unmerged.

## Scope

Implement the Gate 3 crawl and extraction layer using mature Node.js libraries. Do not introduce a Python sidecar, external queue broker, new persistent database, or production service activation.

### Library choices

- Crawling: Crawlee `CheerioCrawler` with built-in request retry, autoscaling and robots/rate controls.
- HTML parsing: Cheerio (provided by Crawlee).
- Email validation: `email-addresses` for syntax parsing; `mailchecker` for disposable-domain classification.
- PDF: `pdfjs-dist` in bounded worker threads.
- XLS/XLSX: `xlsx` in bounded worker threads.
- CSV: `csv-parse` in bounded worker threads.
- Network checks: Node `dns/promises`, `net`, and the same `ipaddr.js` destination policy as Gate 2.
- Concurrency: Node `worker_threads`; no Redis/BullMQ.

Exact package versions and lockfile changes must be generated and verified by npm in CI/development tooling; do not hand-edit lockfile metadata.

## Component boundaries

1. `src/crawl/ssrfGuard.ts`: shared destination policy adapter. Must align with Gate 2's `SOURCE_CONNECTOR_PRIVATE_ALLOWLIST` semantics: exact hostname/IP entries only, resolve every attempt, reject mixed restricted DNS answers unless explicitly authorized, pin the selected address, preserve original hostname for TLS SNI, and revalidate every redirect. Do not weaken or independently redefine Gate 2 policy.
2. `src/crawl/emailExtraction.ts`: Cheerio DOM extraction, `data-cfemail` XOR decoding, and minimal `[at]`/`(at)`/`[dot]` normalization followed by library syntax validation.
3. `src/crawl/documentWorker.ts` and worker entry point: PDF/XLS/XLSX/CSV parsing in worker threads only. Transfer bounded `ArrayBuffer` payloads; enforce 15 MiB input cap, row/page/output caps, per-task timeout and bounded worker count.
4. `src/crawl/workerPool.ts`: fixed-size worker pool, bounded queue, cancellation, worker replacement after failure and deterministic shutdown.
5. `src/workers/crawleeDaemon.ts`: Crawlee orchestration and queue adapter boundary. It must remain dormant unless an explicit runtime enable flag is set; no PM2 registration or live crawl activation in this track.
6. PostgreSQL queue adapter: integrate only against the authoritative Gate 2 `seed_urls`/lease contract when that code is available on the target base; Gate 2 closure does not imply its draft PR is merged. Use existing PostgreSQL leases and `FOR UPDATE SKIP LOCKED`; do not author migrations or guess schema columns in this increment.

## Security requirements

- Resolve hostnames immediately before each connection attempt and pin the validated address for the socket connection.
- Reject loopback, private, link-local, multicast, reserved, unspecified and cloud metadata destinations, including IPv4-mapped IPv6 forms, consistent with Gate 2 policy.
- Revalidate every redirect target and cap redirect depth.
- Prevent DNS rebinding by ensuring the actual socket connects to the pinned address; preserve Host header and TLS SNI for the original hostname.
- Fail closed on malformed URLs, unsupported schemes, mixed unsafe DNS answers, resolution failures and policy errors.
- Enforce response byte limits while streaming, not only after buffering.
- Do not log page bodies, extracted PII, credentials or full URLs containing secrets.

## Memory and workload limits

- Default worker count: `max(1, min(2, availableParallelism() - 1))`; allow an explicit bounded override with a hard ceiling of 4.
- Maximum document input: 15 MiB.
- Bound queued tasks, per-document pages/rows/cells, extraction output, crawl concurrency, request timeout and redirect count.
- Never transfer an unbounded document or unbounded result set to a worker.
- Keep crawler and parser memory budgets separate; worker crashes must not terminate the daemon.

## Recovery and database boundary

- Use the Gate 2 PostgreSQL lease/retry/DLQ contract only when its exact schema and implementation are available on the target base.
- No Gate 3 database migration is included in this initial increment.
- No production database connection, schema mutation, VPS change, PM2 process, deployment or live crawl is permitted.
- Integration tests use only the existing ephemeral runner-scoped PostgreSQL service when a verified adapter contract is available.

## Delivery increments

1. Lock library/dependency versions and establish the SSRF parity adapter and unit tests.
2. Implement HTML/email extraction and obfuscation tests.
3. Implement bounded worker pool and document parsers with malformed/oversized/timeout tests.
4. Implement Crawlee daemon with mocked queue adapter and network boundary tests.
5. Integrate the accepted Gate 2 queue/lease contract without schema invention.
6. Run typecheck, unit/integration tests, build, SSRF regression suite and a controlled end-to-end test against test fixtures/local mock servers.
7. Keep PR draft/unmerged until Gate 3 implementation, review and CI are green.

## Acceptance checklist

- [ ] Crawlee daemon uses `CheerioCrawler`, robots/rate controls and bounded concurrency.
- [ ] Normal, Cloudflare-obfuscated and bracket-obfuscated HTML email cases pass.
- [ ] PDF, XLS, XLSX and CSV extraction executes only in bounded worker threads.
- [ ] Zero-copy transfer contract is tested; input/output caps are enforced.
- [ ] DNS pinning, IPv4/IPv6 destination policy parity and redirect revalidation pass.
- [ ] DNS rebinding, mixed DNS answers, metadata IPs, IPv4-mapped IPv6 and redirect-to-private tests fail closed.
- [ ] Worker crash, timeout, cancellation and graceful shutdown tests pass.
- [ ] PostgreSQL lease/retry integration is implemented only against accepted Gate 2 schema.
- [ ] Typecheck, unit/integration tests and production build pass.
- [ ] No production DB/schema, PM2, VPS, deployment or live crawl changes.
- [ ] PR remains draft/unmerged until Gate 3 implementation, review and CI.

## Known dependency

The current `main` branch does not contain the Gate 2 connector/lease implementation. Gate 2 destination policy and lease implementation are on PR #26, which remains draft/unmerged. Gate 3 may proceed with independent extraction and worker components. SSRF policy and lease integration must wait until the exact Gate 2 contract is available on the target base; do not copy an unreviewed or divergent implementation.
