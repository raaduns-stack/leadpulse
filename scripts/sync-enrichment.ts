import { createDatabasePool } from '../src/db.ts';
import { syncSearxngConfig } from '../src/searxngSync.ts';

const pool = createDatabasePool();
try {
  const result = await syncSearxngConfig(pool);
  if (!result.written || !result.restarted) throw new Error('SearXNG configuration was not activated');
  process.stdout.write('SearXNG configuration synchronized.\n');
} finally {
  await pool.end();
}
