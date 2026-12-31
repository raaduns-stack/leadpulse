import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { ResponseWithUrl } from '@crawlee/http-client';
import { createCrawleeDaemon } from '../../src/crawler/crawleeDaemon.ts';
import { createPostgresSeedSource } from '../../src/crawler/postgresSeedSource.ts';
import pg from 'pg';

test('controlled crawl extracts HTML emails and persists them idempotently in PostgreSQL', { skip: !process.env.DATABASE_URL }, async t => {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: 'leadpulse-gate3-e2e-test', max: 1 });
  t.after(() => db.end());
  await db.query(`CREATE TEMP TABLE seed_urls (id BIGSERIAL PRIMARY KEY, url TEXT NOT NULL, hop_depth SMALLINT NOT NULL, source_client_id BIGINT, campaign_id BIGINT, keyword VARCHAR(255), discovery_source VARCHAR(40) NOT NULL DEFAULT 'record_queue', discovered_from TEXT, status VARCHAR(30) NOT NULL, retry_count INT NOT NULL DEFAULT 0, max_retries INT NOT NULL DEFAULT 3, queued_at TIMESTAMPTZ, lease_expires_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, last_error TEXT, UNIQUE(url, hop_depth)) ON COMMIT PRESERVE ROWS`);
  await db.query(`CREATE TEMP TABLE extracted_emails (email TEXT NOT NULL, domain TEXT NOT NULL, source_client_id BIGINT, campaign_id BIGINT, keyword TEXT, source_url TEXT, source_type TEXT, status TEXT NOT NULL DEFAULT 'pending', UNIQUE(email)) ON COMMIT PRESERVE ROWS`);
  const server = http.createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><body>Contact <span>crawl</span> team: <b>gate3@example.test</b><a href="/team">Team</a><a href="https://external.test/contact">External</a></body></html>');
      return;
    }
    if (req.url === '/team') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><body>Sales: sales@example.test</body></html>');
      return;
    }
    res.writeHead(404); res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;

  // Test-only transport: the production PinnedHttpClient remains responsible for
  // public-IP validation. This transport permits the fixture server on loopback.
  const fixtureHttpClient = {
    async sendRequest(request) {
      const requested = new URL(request.url);
      if (requested.hostname === 'external.test') {
        const body = requested.pathname === '/contact' ? '<html><body>External page</body></html>' : '';
        return new ResponseWithUrl(Buffer.from(body), { status: requested.pathname === '/contact' ? 200 : 404, headers: { 'content-type': 'text/html' }, url: request.url });
      }
      const response = await fetch(request.url, { method: request.method, headers: request.headers });
      return new ResponseWithUrl(Buffer.from(await response.arrayBuffer()), {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        url: request.url,
      });
    },
  };

  await db.query(`INSERT INTO seed_urls (id,url,hop_depth,source_client_id,campaign_id,keyword,status,queued_at) VALUES (901,$1,0,41,7,'gate3-fixture','pending',NOW())`, [`${origin}/`]);
  const pool = {
    async connect() { return { query: db.query.bind(db), release() {} }; },
    query: db.query.bind(db),
  };
  const seeds = createPostgresSeedSource(pool, { leaseSeconds: 60, batchSize: 10 });
  let completed = false;
  let persistedCount = 0;
  const resultSink = async result => {
    for (const item of result.emails) {
      const domain = item.email.slice(item.email.lastIndexOf('@') + 1).toLowerCase();
      await db.query(`INSERT INTO extracted_emails (email,domain,source_client_id,campaign_id,keyword,source_url,source_type,status) VALUES ($1,$2,$3,$4,$5,$6,'html','pending') ON CONFLICT (email) DO NOTHING`, [item.email, domain, result.sourceClientId ?? null, result.campaignId ?? null, result.keyword ?? null, result.url]);
      persistedCount += 1;
    }
  };
  const originalComplete = seeds.complete.bind(seeds);
  seeds.complete = async seed => { await originalComplete(seed); completed = true; };

  const daemon = createCrawleeDaemon({ seeds, onResult: resultSink, pollMs: 10, perDomainDelayMs: 0, httpClient: fixtureHttpClient });
  const prior = process.env.CRAWLFORGE_ENABLED;
  process.env.CRAWLFORGE_ENABLED = 'true';
  try {
    const running = daemon.start();
    const deadline = Date.now() + 8_000;
    while ((!completed || persistedCount < 2) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    const result = await db.query('SELECT email,domain,source_client_id,campaign_id,keyword,status FROM extracted_emails ORDER BY email');
    const rows = result.rows;
    assert.equal(completed, true, 'root seed should be completed after successful crawl');
    assert.equal(rows.length, 2, 'root and same-domain page emails should be persisted in PostgreSQL');
    assert.deepEqual(rows.map(row => row.email), ['gate3@example.test', 'sales@example.test']);
    assert.ok(rows.every(row => row.status === 'pending' && Number(row.source_client_id) === 41 && Number(row.campaign_id) === 7 && row.keyword === 'gate3-fixture'), JSON.stringify(rows));
    const seedState = await db.query('SELECT status,completed_at FROM seed_urls WHERE id=901');
    assert.equal(seedState.rows[0].status, 'done');
    assert.ok(seedState.rows[0].completed_at);
    let externalState = { rows: [] };
    const externalDeadline = Date.now() + 8_000;
    while (Date.now() < externalDeadline) {
      externalState = await db.query("SELECT status,hop_depth,discovered_from,source_client_id,campaign_id FROM seed_urls WHERE domain='external.test'");
      if (externalState.rows[0]?.status === 'done') break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(externalState.rows.length, 1);
    assert.equal(externalState.rows[0].status, 'done');
    assert.equal(Number(externalState.rows[0].hop_depth), 1);
    assert.equal(externalState.rows[0].discovered_from, `${origin}/`);
    assert.equal(Number(externalState.rows[0].source_client_id), 41);
    assert.equal(Number(externalState.rows[0].campaign_id), 7);
    await daemon.stop();
    await running;
  } finally {
    if (prior === undefined) delete process.env.CRAWLFORGE_ENABLED; else process.env.CRAWLFORGE_ENABLED = prior;
  }
});
