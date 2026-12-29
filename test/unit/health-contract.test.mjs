import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('liveness endpoint does not depend on PostgreSQL', async () => {
  const source = await readFile(new URL('../../src/app/api/health/route.ts', import.meta.url), 'utf8');
  assert.match(source, /status: 'ok'/);
  assert.doesNotMatch(source, /createDatabasePool|DATABASE_URL|SELECT 1/);
});

test('readiness endpoint uses the schema readiness check and returns 503 on failure', async () => {
  const source = await readFile(new URL('../../src/app/api/ready/route.ts', import.meta.url), 'utf8');
  assert.match(source, /isDatabaseReady\(pool\)/);
  assert.match(source, /status: 503/);
  assert.match(source, /status: 'not_ready'/);
});
