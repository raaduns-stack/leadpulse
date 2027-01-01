import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPostgresSeedSource } from '../../src/crawler/postgresSeedSource.ts';
import { reapExpiredLeadLeases } from '../../src/workers/leaseRecovery.ts';

test('SIGKILL after seed claim is recovered without losing the seed', { skip: !process.env.DATABASE_URL }, async t => {
  const schema = 'gate7_' + randomUUID().replaceAll('-', '');
  const options = '-c search_path=' + schema;
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options, max: 4 });
  let child;
  try {
    await pool.query('CREATE SCHEMA ' + schema);
    await pool.query(`CREATE TABLE seed_urls (
      id BIGSERIAL PRIMARY KEY,url TEXT NOT NULL,domain VARCHAR(255) NOT NULL DEFAULT 'example.test',
      hop_depth INTEGER NOT NULL DEFAULT 0,source_client_id BIGINT,campaign_id BIGINT,keyword TEXT,
      discovery_source VARCHAR(30) DEFAULT 'record_queue',discovered_from TEXT,status VARCHAR(20) NOT NULL DEFAULT 'pending',
      retry_count INTEGER NOT NULL DEFAULT 0,max_retries INTEGER NOT NULL DEFAULT 3,queued_at TIMESTAMPTZ,
      lease_expires_at TIMESTAMPTZ,completed_at TIMESTAMPTZ,last_error TEXT,
      UNIQUE(url,hop_depth))`);
    const inserted = await pool.query("INSERT INTO seed_urls(url,status) VALUES('https://example.test/crash','pending') RETURNING id");
    const childCode = `import pg from 'pg'; import { createPostgresSeedSource } from './src/crawler/postgresSeedSource.ts'; const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:process.env.GATE7_SCHEMA_OPTIONS}); const source=createPostgresSeedSource(pool,{leaseSeconds:30,batchSize:1}); const rows=await source.claim(1); if(!rows.length) process.exit(3); console.log('LEASE_CLAIMED'); await new Promise(()=>{});`;
    child = spawn(process.execPath, ['--experimental-strip-types','--input-type=module','-e',childCode], {
      cwd: process.cwd(), env: { ...process.env, GATE7_SCHEMA_OPTIONS: options }, stdio: ['ignore','pipe','pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    await Promise.race([
      once(child.stdout, 'data'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('child did not claim seed')), 10000)),
    ]);
    assert.match(output, /LEASE_CLAIMED/);
    child.kill('SIGKILL');
    await once(child, 'close');
    await pool.query("UPDATE seed_urls SET lease_expires_at=NOW()-INTERVAL '1 second' WHERE id=$1", [inserted.rows[0].id]);
    const source = createPostgresSeedSource(pool, { leaseSeconds: 30, batchSize: 1 });
    assert.deepEqual(await source.claim(1), []);
    let state = await pool.query('SELECT status,retry_count,queued_at FROM seed_urls WHERE id=$1', [inserted.rows[0].id]);
    assert.equal(state.rows[0].status, 'pending');
    assert.equal(Number(state.rows[0].retry_count), 1);
    await pool.query('UPDATE seed_urls SET queued_at=NOW() WHERE id=$1', [inserted.rows[0].id]);
    const recovered = await source.claim(1);
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].id, String(inserted.rows[0].id));
  } finally {
    if (child && child.exitCode === null) child.kill('SIGKILL');
    await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').catch(() => undefined);
    await pool.end();
  }
});

test('expired lead leases retry with backoff and reach the dead-letter state', { skip: !process.env.DATABASE_URL }, async () => {
  const schema = 'gate7_' + randomUUID().replaceAll('-', '');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema });
  try {
    await pool.query('CREATE SCHEMA ' + schema);
    await pool.query(`CREATE TABLE extracted_emails (
      id BIGSERIAL PRIMARY KEY,status VARCHAR(20) NOT NULL,retry_count INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 3,available_at TIMESTAMPTZ,locked_at TIMESTAMPTZ,
      lease_expires_at TIMESTAMPTZ,error_message TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const inserted = await pool.query("INSERT INTO extracted_emails(status,lease_expires_at) VALUES('processing',NOW()-INTERVAL '1 second') RETURNING id");
    for (let attempt=1; attempt<=3; attempt++) {
      const client = await pool.connect();
      try { await client.query('BEGIN'); assert.equal(await reapExpiredLeadLeases(client),1); await client.query('COMMIT'); }
      finally { client.release(); }
      const state = await pool.query('SELECT status,retry_count,available_at,lease_expires_at FROM extracted_emails WHERE id=$1',[inserted.rows[0].id]);
      assert.equal(Number(state.rows[0].retry_count),attempt);
      if (attempt<3) {
        assert.equal(state.rows[0].status,'pending');
        assert.ok(state.rows[0].available_at);
        await pool.query("UPDATE extracted_emails SET status='processing',lease_expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",[inserted.rows[0].id]);
      } else {
        assert.equal(state.rows[0].status,'dead_letter');
        assert.equal(state.rows[0].lease_expires_at,null);
      }
    }
  } finally {
    await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').catch(() => undefined);
    await pool.end();
  }
});
