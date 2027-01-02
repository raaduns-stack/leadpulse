# Technical Specification v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

## Confirmed Routing Contract
- Primary domain: `https://leadspulse.uk` (landing & `/main` dashboard).
- Campaign centre: `https://campaign.leadspulse.uk` (Listmonk on `127.0.0.1:9000` behind Nginx with `auth_request`).
- Shared cookie domain: `.leadspulse.uk`.

## Pipeline & Enrichment Summary
- Read-only discovery source: `trustedg_alpha-marketing-saas.clients` with bucketed `FOR UPDATE SKIP LOCKED` leases.
- Extraction: Crawlee (`CheerioCrawler`) + `worker_threads` (PDF/XLSX/CSV up to 15 MB) with SSRF defenses.
- Enrichment: SearXNG (`127.0.0.1:8080`) + `smolagents` (`127.0.0.1:8090/enrich`) with domain deduplication, free-webmail bypass, exact-email-first lookup, and `NO_PROXY` loopback protection.
- Campaign & relay: Listmonk sync + multi-sender relay (`custom_smtp`, `google_apps_script`) with rolling 24h quotas and transactional pre-send suppression.


## Crawlee Seed Scheduling & Domain Isolation — CTO Decision (2027-01-02)

The following requirements supplement the pipeline summary and are governed by section 5.3 of `LEADPULSE_SOURCE_OF_TRUTH.md`:

- Schedule a normalized base-domain/root URL before path-level seed URLs for the same domain. Only use same-domain path URLs as fallback when the base-domain seed is not available for processing.
- Crawlee discovers external links but queues exactly one normalized root seed per external domain (`discovery_source = 'crawl_external'`); repeated paths and links to that domain do not create additional domain seeds. `discovered_from` retains the referring page.
- A Crawlee process follows only same-domain links. External domains are never fetched in the current process; each queued domain root is claimed and crawled independently.
- Exact Serper result URLs (including direct document deep links) and other explicit URL seeds remain independent targets, even when their domain already has a Crawlee seed. Global exact-URL uniqueness applies to all rows; normalized-domain uniqueness applies only to `crawl_external` rows.
- `seed_urls.id` remains the primary key. Conflicting older descriptions are superseded by this contract.
- **Status:** CTO-approved for implementation (2027-01-02); see migration 020 and associated tests for implementation evidence.
