import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { normalizeSeedUrl } from '../../../../lib/seedUrl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  let body: { urls?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }); }
  if (!Array.isArray(body.urls) || body.urls.length < 1 || body.urls.length > 500 || body.urls.some(value => typeof value !== 'string' || value.length > 2048)) {
    return NextResponse.json({ error: 'Provide between 1 and 500 URLs' }, { status: 400 });
  }
  const normalized = body.urls.map(value => normalizeSeedUrl(value));
  if (normalized.some(value => value === null)) return NextResponse.json({ error: 'Every URL must be a valid public HTTP or HTTPS URL' }, { status: 400 });
  const seeds = normalized.flatMap(value => value ? [
    { url: value.exactUrl, domain: value.domain },
    { url: value.rootUrl, domain: value.domain },
  ] : []);
  const uniqueSeeds = [...new Map(seeds.map(seed => [seed.url, seed])).values()];
  const pool = createDatabasePool();
  let client;
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    if (user.role !== 'admin' && user.role !== 'operator') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    client = await pool.connect();
    await client.query('BEGIN');
    let inserted = 0;
    let suppressed = 0;
    for (const seed of uniqueSeeds) {
      const blocked = await client.query('SELECT 1 FROM suppression_list WHERE lower(domain) = lower($1) LIMIT 1', [seed.domain]);
      if (blocked.rowCount) { suppressed++; continue; }
      const result = await client.query(
        `INSERT INTO seed_urls (url, domain, discovery_source, hop_depth, status)
         VALUES ($1, $2, 'bulk_fallback', 0, 'pending')
         ON CONFLICT (url, hop_depth) DO NOTHING RETURNING id`,
        [seed.url, seed.domain],
      );
      inserted += result.rowCount ?? 0;
    }
    await client.query('COMMIT');
    return NextResponse.json({ inserted, suppressed, submitted: body.urls.length, message: `${inserted} seed URL(s) queued; ${suppressed} suppressed.` }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    return NextResponse.json({ error: 'Unable to queue seed URLs' }, { status: 503 });
  } finally {
    client?.release();
    await pool.end();
  }
}
