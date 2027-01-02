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
  assert.match(calls[2].sql, /CASE WHEN url ~ '\\^https\\?:\\/\\/\\[\\^\\/\\?#\\]\\+\\/\\?\\(\\[\\?#\\]\\.\\*\\)\\?\\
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
  }, ['https://www.external.example/contact#team', 'https://external.example/about?ref=source', 'mailto:team@example.test']);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO seed_urls/);
  assert.match(calls[0].sql, /ON CONFLICT \(url\) DO NOTHING/);
  assert.deepEqual(calls[0].params, [
    'https://external.example/', 'external.example', '9223372036854775806', '7',
    'keyword_fallback', 'supplier', 1, 'https://root.example/start',
  ]);
});
 THEN 0 ELSE 1 END/);
  assert.match(calls[2].sql, /domain ASC,\\s*hop_depth ASC,\\s*id ASC/);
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

test('spider-discovered external URLs are persisted with inherited provenance and hop depth', async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql: String(sql), params }); return { rowCount: 1, rows: [] }; } };
  const source = createPostgresSeedSource(pool);
  await source.discover({
    url: 'https://root.example/start', hopDepth: 0, sourceClientId: '9223372036854775806',
    campaignId: '7', keyword: 'supplier', discoverySource: 'keyword_fallback',
  }, ['https://external.example/contact#team', 'https://external.example/contact#team', 'mailto:team@example.test']);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO seed_urls/);
  assert.match(calls[0].sql, /ON CONFLICT \(url\) DO NOTHING/);
  assert.deepEqual(calls[0].params, [
    'https://external.example/contact', 'external.example', '9223372036854775806', '7',
    'keyword_fallback', 'supplier', 1, 'https://root.example/start',
  ]);
});
