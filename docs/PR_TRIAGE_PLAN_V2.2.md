# LeadPulse — PR Triage & Merge Guardrails

**Repository:** `raaduns-stack/leadpulse`  
**Authority:** `LEADPULSE_SOURCE_OF_TRUTH.md` and the CTO's latest explicit decisions supersede this historical planning note.

## 1. Merge and deployment policy

- Pull requests are proposals until merged; `main` is the repository source of truth.
- A merge to `main` triggers the CI workflow. A successful CI run on the pushed `main` commit triggers the production deployment workflow.
- The deployment workflow transfers the exact CI-tested commit, installs dependencies, builds, activates the release through PM2 and checks the application health endpoint. A failed deployment attempts to restore the previous release.
- Review exact changed files, CI results, branch freshness, mergeability and production impact before merging.
- Documentation-only scope does not suppress the production deployment workflow.

## 2. Binding production boundaries

- Exactly one PostgreSQL 17 instance and one persistent application database: `leadpulse_uk`, shared by LeadPulse and Listmonk/Campaigns.
- No second logical Listmonk database, database container/volume, remote campaign database, or persistent staging/development database.
- Prove pinned Listmonk schema/search_path, migration, extension and least-privilege compatibility before any database changes. If incompatible, stop and ask the CTO; do not create another database.
- CI integration tests may use only an ephemeral runner-scoped PostgreSQL service and must never use production credentials or data.
- Public routes: `https://leadpulse.uk/`, `https://leadpulse.uk/main`, and `https://leadpulse.uk/campaigns`. Campaigns subdomain routing and parent-domain cookie assumptions are not the approved MVP contract.
- Gate 1 remains ON HOLD until formal CTO acceptance. Gate 3 remains DEFERRED.

## 3. Historical plan status

The earlier PR sequence and topology notes in this document were a point-in-time plan. They are not current merge instructions and must not override live PR state, the current `main` branch, or later CTO decisions. Re-audit each PR, its dependencies, CI and changed-file overlap before taking action.

## 4. CTO decisions still requiring separate confirmation

- Sender daily-limit default remains unresolved; keep configurable and do not select 50 or 100.
- Do not freeze enrichment delay/jitter defaults; keep numeric pacing admin-configurable.
