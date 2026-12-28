# LeadPulse

LeadPulse application repository.

Production-domain target: `leadspulse.uk` (registration and DNS cutover pending).

Engineering source of truth: the LeadPulse Engineering Specification and Engineering Handoff Pack v2.2.

Development follows feature branches and pull requests. GitHub Actions runs CI using disposable PostgreSQL services. Merging an approved pull request into `main` triggers production deployment.

The production VPS is a deployment target only. CI must never connect to production services.
