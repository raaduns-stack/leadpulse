# LeadPulse (CrawlForge) — Gate 1–7 Review

**Date:** December 29, 2026  
**Repository:** `raaduns-stack/leadpulse`  
**Status:** Point-in-time snapshot (verify live GitHub state before merging or deploying)

## Confirmed Architecture Decisions

- **Queue / DLQ management:** Retain PostgreSQL `FOR UPDATE SKIP LOCKED` bucketed claims/leases for the single-VPS baseline; adopt a mature queue/DLQ broker (e.g., BullMQ/Redis) only if SQL leases are outgrown.
- **Gate 7 monitoring:** Add **Prometheus + Grafana** (alongside PM2/logrotate and `pg_dump` backup/restore verification).
- **Enrichment engine:** Keep **self-hosted SearXNG + `smolagents`** as-is (with Serper.dev as optional/fallback discovery).

## Summary Matrix (Gates 1–7)

| Gate | Status (per log) | Core Tech Stack | Biggest Remaining Gap |
| :--- | :--- | :--- | :--- |
| **Gate 1** | **PASSED — CTO-approved scope** | Next.js (App Router), PostgreSQL 17, AES-256-GCM | None within the explicitly approved Gate 1 scope |
| **Gate 2** | **IN REVIEW** | TypeScript, PostgreSQL (`FOR UPDATE SKIP LOCKED`), MySQL/PG read-only connector, Serper.dev | Final Gate 2 implementation review and acceptance |
| **Gate 3** | **NOT STARTED** | Node.js/TypeScript, Crawlee (`CheerioCrawler`), `worker_threads`, document parsers | Implementation and verification |
| **Gate 4** | **NOT STARTED** | `email-addresses`/`validator`, `mailchecker`, `dns/promises`, Reacher (optional), SearXNG, `smolagents` | Implementation and verification |
| **Gate 5** | **NOT STARTED** | Next.js Leads Explorer, PostgreSQL, Listmonk API, CSV export | Implementation and verification |
| **Gate 6** | **BLOCKED** | Listmonk, Node.js sender relay, SMTP, Google Apps Script, reply poller, webhooks | Implementation and verification |
| **Gate 7** | **NOT STARTED** | PM2, Prometheus + Grafana, PostgreSQL leases/reaper, GitHub Actions CI | Implementation and verification |

## Gate-by-Gate Breakdown

### Gate 1 — Auth & Security Baseline

- **Approved scope:** Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM credential handling and unauthenticated API response baseline.
- **Achieved:** PR #34 merged. CI passed unit tests, typecheck, production build, PostgreSQL 17 integration and migration integrity. Same-origin protections, session/cookie regression coverage and deploy workflow validation are included.
- **Status:** PASSED against the scope explicitly approved by the CTO. Additional infrastructure, DNS/TLS, Nginx, Listmonk and Campaigns integration checks are not Gate 1 acceptance conditions in this status record.

### Gate 2 — Record-Driven Discovery, Query Rules & Fallback Seeding

- **Tasks:** Non-repeating bucketed claims (`FOR UPDATE SKIP LOCKED`) against the read-only source dataset, pre-seed `suppression_list` checks, website-first seeding (`hop_depth = 0`), admin `serper_query_rules` with dry-run & spend/request caps, plus keyword/bulk-URL fallbacks.
- **Status:** Implementation is tracked separately; PR #26 remains draft/unmerged.
- **Tech:** TypeScript, Node.js, PostgreSQL (`FOR UPDATE SKIP LOCKED`), `mysql2` + `pg` read-only connectors, Serper.dev API.

### Gate 3 — Crawl, Document Extraction & SSRF Guard

- **Tasks:** Continuous Crawlee ingestion, HTML email extraction and obfuscation decoding, binary document parsing via worker threads, robots.txt bypass, request-rate limits, SSRF protections and stale-lock reaping.
- **Status:** NOT STARTED.
- **Tech:** Node.js/TypeScript, Crawlee, `worker_threads`, document parsers.

### Gate 4 — Scrubbing, Verification & Enrichment

- **Tasks:** Local scrubbing, DNS MX checks, optional Reacher verification and enrichment through SearXNG + `smolagents`.
- **Status:** NOT STARTED.
- **Tech:** Email validation, DNS, Reacher (optional), SearXNG, Python `smolagents` + FastAPI, configurable LLM.

### Gate 5 — Filtering, Export, Suppression & Listmonk Push

- **Tasks:** Leads Explorer filtering/search/selection, CSV export, suppression exclusions and idempotent push to Listmonk.
- **Status:** NOT STARTED.
- **Tech:** Next.js, PostgreSQL, Listmonk API/DB integration.

### Gate 6 — Throttled Multi-Sender Dispatch & Feedback Loop

- **Tasks:** Atomic sender rotation, rolling quotas and jitter, pre-send suppression blocking, reply polling and webhook feedback.
- **Status:** BLOCKED pending its prerequisites.
- **Tech:** Listmonk, Node.js sender relay, SMTP, Google Apps Script Web Apps, reply poller and webhooks.

### Gate 7 — Crash & Duplicate-Send Recovery

- **Tasks:** Worker fault injection, stale-lease recovery, retry/DLQ limits, duplicate-send prevention, restore verification and monitoring.
- **Status:** NOT STARTED.
- **Tech:** PM2, Prometheus + Grafana, PostgreSQL leases/reaper, GitHub Actions CI and `pg_dump`.
