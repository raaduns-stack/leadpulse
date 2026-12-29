# LeadPulse — Authentication & Campaigns Integration Contract

## Canonical URLs and Cookie Scope
- Primary portal & dashboard: `https://leadpulse.uk/`
- Campaign centre (Listmonk): `https://campaigns.leadpulse.uk/`
- Shared cookie scope: `Domain=.leadpulse.uk` (`HttpOnly`, `Secure`, `SameSite=Lax` in production)
- Earlier `/campaigns` path-prefix drafts and `leadpulse.uk` spellings are superseded.

## Perimeter Enforcement
- Nginx is the sole public ingress (`ports 80/443`).
- `campaigns.leadpulse.uk` enforces authentication via Nginx `auth_request` against LeadPulse's session authority before proxying to Listmonk on loopback `127.0.0.1:9000`.
- Unauthenticated API requests return `401`.
- Do not rely on static shared-admin credential injection without proving Listmonk session/RBAC compatibility.
