# LeadPulse

LeadPulse application repository.

Canonical production domain: `https://leadspulse.uk`.

Engineering source of truth: `LEADPULSE_SOURCE_OF_TRUTH.md`, with the Technical Specification and Engineering Handoff Pack v2.2 as living implementation references.

Development follows feature branches and pull requests. GitHub Actions runs CI using disposable PostgreSQL services. Merging an approved pull request into `main` triggers production deployment.

The production VPS is a deployment target only. CI must never connect to production services.
