# Gate 1 Closure Runbook (Subdomain SSO & Hardening)

- **Branch:** `feat/gate1-closure`
- **Cookie contract:** `HttpOnly`, `Secure`, `SameSite=Lax`, parent-domain scope `.leadpulse.uk` on login and logout.
- **Health vs. readiness:** `/api/health` remains lightweight liveness; `/api/ready` checks PostgreSQL connectivity and required auth tables (`users`, `user_sessions`, `login_attempt_limits`).
- **Nginx & TLS:** Configure `leadpulse.uk` (`127.0.0.1:3000`) and `campaigns.leadpulse.uk` (`127.0.0.1:9000`) with `auth_request` and Cloudflare DNS-only origin TLS validation before enabling proxy.
- **Database & Listmonk:** Keep single PostgreSQL 17 server with least-privilege runtime roles (`fastuser` isolated from runtime) and verify Listmonk SSO session behavior.
