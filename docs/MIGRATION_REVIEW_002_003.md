# Migration review: 002 and 003

Status: static review only. No migration has been run against production.

## 002_auth_and_sessions.sql

Creates:
- `users`: bigint identity primary key, unique email, password hash, optional full name, constrained role, active flag and creation timestamp.
- `user_sessions`: UUID primary key, FK to users with cascade delete, optional IP/user-agent metadata, expiry, revocation flag and creation timestamp.
- `idx_user_sessions_user_expiry`: user ID and descending expiry index.

`IF NOT EXISTS` makes creation repeatable for compatible objects; it does not validate or repair incompatible existing definitions. Email case normalization is performed by application code, not by this migration. Expired-session cleanup is not scheduled by this schema.

## 003_login_rate_limits.sql

Creates:
- `login_attempt_limits`: email primary key, non-negative failed-attempt count, window start, optional lock expiry and update timestamp.
- `idx_login_attempt_limits_updated`: update timestamp index.

Lockout timing and cleanup are application-enforced. `IF NOT EXISTS` does not repair incompatible existing objects.

## Dependencies and order

Apply 002 before 003. Readiness requires `users`, `user_sessions` and `login_attempt_limits`.

Neither migration creates databases, roles, grants, extensions or servers. The approved topology is one existing PostgreSQL 17.12 server with logical databases `leadpulse_uk` and `listmonk`; migrations 002/003 belong only to `leadpulse_uk`.

## Preflight evidence required before migration

1. Confirm target is production `leadpulse_uk`, never the Listmonk database.
2. Confirm a verified, restorable production backup and rollback procedure.
3. Record migration state/checksums and inspect existing objects.
4. Compare definitions, constraints, indexes, ownership and grants; stop on drift.
5. Confirm reviewed migration runner and successful-application tracking.
6. Confirm readiness remains false until all required objects exist.
7. Obtain explicit CTO authorization after Gate 1 evidence review.

No production query or migration is performed by this document.
