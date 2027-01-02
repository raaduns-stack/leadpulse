import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresSeedSource } from '../../src/crawler/postgresSeedSource.ts';

const leaseToken = '2026-12-30 11:00:00.123456+00';

test('PostgreSQL claims carry the exact database lease token', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes('RETURNING seed.id')) return { rows: [{ id: '41', url: 'https://example.com', hop_depth: 0, lease_token: leaseToken }] };
      return { rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client, query: async () => ({ rows: [] }) };
  const [seed] = await createPostgresSeedSource(pool).claim(1);
  assert.equal(seed.id, '41');
  assert.equal(seed.leaseToken, leaseToken);
  assert.match(calls[2].sql, /queued_at::text AS lease_token/);
  const domainOrder = calls[2].sql.indexOf('ORDER BY domain ASC, base_priority ASC, hop_depth ASC, id ASC');
  const finalOrder = calls[2].sql.indexOf('ORDER BY picked.domain ASC, picked.base_priority ASC, picked.hop_depth ASC, picked.id ASC');
  assert.ok(domainOrder >= 0, 'claim selection groups seeds by domain and prioritizes base URLs');
  assert.ok(finalOrder > domainOrder, 'returned leased rows preserve the database claim priority');
});

test('complete and fail are fenced by lease token and unexpired lease', async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql: String(sql), params }); return { rowCount: 0, rows: [] }; } };
  const source = createPostgresSeedSource(pool);
  const seed = { id: '41', url: 'https://example.com', hopDepth: 0, leaseToken };
  await source.complete(seed);
  await source.fail(seed, 'network error');
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.match(call.sql, /queued_at = \$[23]::timestamptz/);
    assert.match(call.sql, /lease_expires_at > clock_timestamp\(\)/);
  }
  assert.equal(calls[0].params[1], leaseToken);
  assert.equal(calls[1].params[2], leaseToken);
});

test('spider-discovered external domains are queued as independent normalized root seeds', async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql: String(sql), params }); return { rowCount: 1, rows: [] }; } };
  const source = createPostgresSeedSource(pool);
  await source.discover({
    url: 'https://root.example/start', hopDepth: 0, sourceClientId: '9223372036854775806',
    campaignId: '7', keyword: 'supplier', discoverySource: 'keyword_fallback',
  }, ['https://external.example/contact#team', 'https://external.example/about', 'https://www.external.example/contact', 'mailto:team@example.test']);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO seed_urls/);
  assert.match(calls[0].sql, /ON CONFLICT DO NOTHING/);
  assert.deepEqual(calls[0].params, [
    'https://external.example/', 'external.example', '9223372036854775806', '7',
    'crawl_external', 'supplier', 1, 'https://root.example/start',
  ]);
});
