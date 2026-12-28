import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Client } = pg;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS_DIR = resolve(ROOT, 'migrations');
const LOCK_KEY = 'leadpulse:migrations:v1';
const mode = process.argv[2] ?? '--check';

if (!['--check', '--apply'].includes(mode)) {
  console.error('Usage: npm run db:migrate -- [--check|--apply]');
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required; no default database target is permitted.');
  process.exit(2);
}

function fail(message) {
  throw new Error(message);
}

async function loadMigrations() {
  const names = (await readdir(MIGRATIONS_DIR))
    .filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en'));
  const seen = new Set();
  const migrations = [];
  for (const name of names) {
    const sequence = name.slice(0, 3);
    if (seen.has(sequence)) fail(`Duplicate migration sequence: ${sequence}`);
    seen.add(sequence);
    const sql = await readFile(resolve(MIGRATIONS_DIR, name), 'utf8');
    if (!sql.trim()) fail(`Empty migration: ${name}`);
    migrations.push({ name, sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  if (!migrations.length) fail('No numbered SQL migrations found.');
  return migrations;
}

async function countUntrackedPublicObjects(client) {
  const result = await client.query(`
    SELECT COUNT(*)::int AS count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
       AND c.relname <> 'schema_migrations'
  `);
  return result.rows[0].count;
}

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    application_name: 'leadpulse-migration-runner',
  });
  let locked = false;
  try {
    await client.connect();
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);
    locked = true;

    const migrations = await loadMigrations();
    const relation = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
    const ledgerPresent = relation.rows[0].present;

    if (mode === '--apply') {
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.schema_migrations (
          migration_name TEXT PRIMARY KEY,
          checksum CHAR(64) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    } else if (!ledgerPresent) {
      if (await countUntrackedPublicObjects(client)) {
        fail('Untracked public schema objects exist without migration history. Refusing automatic baseline/adoption; reconcile the existing schema explicitly.');
      }
      fail(`Migration ledger is absent; pending migrations: ${migrations.map(item => item.name).join(', ')}`);
    }

    const recorded = ledgerPresent || mode === '--apply'
      ? await client.query('SELECT migration_name, checksum FROM public.schema_migrations ORDER BY migration_name')
      : { rows: [] };
    const applied = new Map(recorded.rows.map(row => [row.migration_name, row.checksum.trim()]));
    const available = new Set(migrations.map(item => item.name));

    for (const [name, checksum] of applied) {
      if (!available.has(name)) fail(`Applied migration file is missing from this checkout: ${name}`);
      const current = migrations.find(item => item.name === name);
      if (current.checksum !== checksum) fail(`Applied migration checksum changed: ${name}`);
    }

    if (applied.size === 0 && await countUntrackedPublicObjects(client) > 0) {
      fail('Untracked public schema objects exist without migration history. Refusing automatic baseline/adoption; reconcile the existing schema explicitly.');
    }

    const pending = migrations.filter(item => !applied.has(item.name));
    if (mode === '--check') {
      if (pending.length) fail(`Pending migrations: ${pending.map(item => item.name).join(', ')}`);
      console.log(`Migration integrity OK: ${applied.size} migrations verified; no pending migrations.`);
      return;
    }

    for (const migration of pending) {
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO public.schema_migrations (migration_name, checksum) VALUES ($1, $2)',
          [migration.name, migration.checksum],
        );
        await client.query('COMMIT');
        console.log(`Applied ${migration.name}`);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Migration failed and was rolled back: ${migration.name}: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }
    console.log(`Migration run complete: ${pending.length} applied, ${applied.size} already recorded.`);
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY]).catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Migration runner failed');
  process.exitCode = 1;
});
