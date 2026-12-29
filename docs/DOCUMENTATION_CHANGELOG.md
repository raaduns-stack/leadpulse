# Documentation changelog

## 2026-12-29 — PostgreSQL schema reconciliation

- CTO selected Option C: reconcile the Technical Specification v2.2 and Engineering Handoff Pack v2.2 field by field.
- Added `docs/POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md` with the source conflict register, proposed canonical resolutions, required invariants, CTO confirmation gates and migration authoring gate.
- Linked the consolidated contract from the technical specification, engineering handoff, implementation status and authentication integration documents.
- Clarified that the handoff DDL is a historical source input and must not be treated as independently executable when it conflicts with the contract.
- Recorded the CTO decision in `LEADPULSE_SOURCE_OF_TRUTH.md`.
- Clarified the deployment documentation: repository PM2 configuration is not proof of production deployment state.
- No executable migrations, application code, CI workflows, server configuration, production database objects or production data were changed.
