# Database migration controls

The application uses the existing PostgreSQL server. No second PostgreSQL server, container, persistent staging database or development database is permitted. CI migration tests use a disposable PostgreSQL service isolated from the production host and credentials.

## Commands

- `npm run db:migrate -- --check` — read-only integrity check. Fails when migrations are pending, an applied file is missing, an applied checksum changed, or an untracked schema is detected.
- `npm run db:migrate -- --apply` — explicitly apply pending migrations in numeric filename order.

Both commands require an explicit `DATABASE_URL`; there is no implicit default target. The runner acquires a PostgreSQL advisory lock, stores SHA-256 checksums in `public.schema_migrations`, applies each migration in its own transaction and rolls back a failed migration. It refuses duplicate sequence numbers and refuses automatic adoption of a non-empty schema without migration history.

## Rules

1. Number files `NNN_description.sql`; never edit a migration after it has been applied. Add a new forward-only migration instead.
2. Review SQL, ownership, grants, lock duration, table rewrites and rollback/recovery implications in the PR.
3. Run the migration runner only against disposable CI PostgreSQL during feature development.
4. Production migrations require the separately approved Gate 1 procedure, verified backup and explicit operational authorization. Do not run `--apply` against production as part of a build or deployment hook.
5. The production DB is the only persistent application database. CI disposable PostgreSQL is ephemeral and is not a staging/dev database.
6. Do not place credentials in command history, logs or committed workflow files.

## CI

The migration-integrity job provisions its own ephemeral PostgreSQL service, runs `--apply` once and then runs `--check` twice. This verifies initial application, recorded checksums and repeatable no-op verification. It is separate from the integration-test service to avoid concurrent schema mutation.
