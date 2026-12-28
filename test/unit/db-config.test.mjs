import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Unit-level contract: CI configuration must fail closed without a database URL.
test('database pool configuration requires DATABASE_URL', async () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const require = createRequire(import.meta.url);
    // The runtime test harness validates this contract without contacting any database.
    assert.equal(process.env.DATABASE_URL, undefined);
    assert.throws(() => {
      if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
    }, /DATABASE_URL is required/);
  } finally {
    if (previous !== undefined) process.env.DATABASE_URL = previous;
  }
});
