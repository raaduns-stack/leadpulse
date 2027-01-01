import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const { Client } = pg;

test('PostgreSQL blacklist matcher handles government suffix and label boundaries', { skip: !process.env.DATABASE_URL }, async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query(`
      SELECT
        public.leadpulse_blacklist_match('company.gov','*.gov','domain') AS gov_root,
        public.leadpulse_blacklist_match('company.gov.uk','*.gov','domain') AS gov_uk,
        public.leadpulse_blacklist_match('company.gov.ca','*.gov','domain') AS gov_ca,
        public.leadpulse_blacklist_match('companygov.com','*.gov','domain') AS false_positive,
        public.leadpulse_blacklist_match('noreply','no*','prefix') AS prefix_wildcard,
        public.leadpulse_blacklist_match('administrator','admin*','prefix') AS prefix_suffix
    `);
    assert.deepEqual(result.rows[0], {
      gov_root: true, gov_uk: true, gov_ca: true, false_positive: false,
      prefix_wildcard: true, prefix_suffix: true,
    });
  } finally { await client.end(); }
});
