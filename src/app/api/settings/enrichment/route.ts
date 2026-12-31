import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { syncSearxngConfig } from '../../../../searxngSync';
import { encryptSecret } from '../../../../security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
function error(message: string, status: number) { return NextResponse.json({ error: message }, { status, headers: noStore }); }

async function adminStatus(request: NextRequest, pool: ReturnType<typeof createDatabasePool>) {
  const user = await authenticateRequest(pool, request.headers.get('cookie'));
  return !user ? 401 : user.role === 'admin' ? 0 : 403;
}

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return error(status === 401 ? 'Unauthorized' : 'Forbidden', status);
    const result = await pool.query(`SELECT filter_role_based_emails,reacher_enabled,reacher_endpoint_url,
      enrichment_provider,searxng_endpoint_url,smolagents_endpoint_url,enrichment_concurrency,
      enrichment_min_delay_seconds,enrichment_max_jitter_seconds,enrichment_daily_request_cap,
      enrichment_searxng_engines,enrichment_retry_limit,enrichment_timeout_seconds,(proxy_urls_enc IS NOT NULL) AS proxy_pool_configured,
      llm_enabled,llm_base_url,llm_model_id,llm_api_key_enc IS NOT NULL AS llm_api_key_saved
      FROM system_settings WHERE id=1`);
    if (!result.rows[0]) return error('Settings are not initialized', 503);
    return NextResponse.json(result.rows[0], { headers: noStore });
  } catch { return error('Unable to load enrichment settings', 500); }
  finally { await pool.end(); }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return error('Forbidden', 403);
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return error(status === 401 ? 'Unauthorized' : 'Forbidden', status);
    const body = await request.json() as Record<string, unknown>;
    const bools = ['filter_role_based_emails','reacher_enabled'];
    if (bools.some(key => typeof body[key] !== 'boolean')) return error('Invalid boolean settings', 400);
    if (!['searxng_smolagents','disabled'].includes(String(body.enrichment_provider))) return error('Invalid enrichment provider', 400);
    for (const key of ['enrichment_concurrency','enrichment_daily_request_cap','enrichment_retry_limit','enrichment_timeout_seconds']) {
      if (!Number.isInteger(body[key]) || Number(body[key]) < 0) return error(`Invalid ${key}`, 400);
    }
    if (Number(body.enrichment_concurrency) < 1 || Number(body.enrichment_retry_limit) > 10 ||
        Number(body.enrichment_timeout_seconds) < 1 || Number(body.enrichment_timeout_seconds) > 300) return error('Enrichment limits are out of range', 400);
    for (const key of ['enrichment_min_delay_seconds','enrichment_max_jitter_seconds']) {
      if (!Number.isFinite(Number(body[key])) || Number(body[key]) < 0 || Number(body[key]) > 3600) return error(`Invalid ${key}`, 400);
    }
    const urls = ['searxng_endpoint_url','smolagents_endpoint_url'];
    for (const key of urls) {
      try { const u = new URL(String(body[key])); if (!['http:','https:'].includes(u.protocol) || u.username || u.password || u.hash) throw new Error(); }
      catch { return error(`Invalid ${key}`, 400); }
    }
    if (body.reacher_enabled) {
      try { const u = new URL(String(body.reacher_endpoint_url)); if (!['http:','https:'].includes(u.protocol) || u.username || u.password) throw new Error(); }
      catch { return error('Reacher endpoint is required and must be an HTTP(S) URL', 400); }
    }
    if (!Array.isArray(body.enrichment_searxng_engines) || body.enrichment_searxng_engines.length > 20 ||
        body.enrichment_searxng_engines.some(x => typeof x !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(x))) return error('Invalid SearXNG engine list', 400);
    if (!Array.isArray(body.proxy_urls) || body.proxy_urls.length > 50 ||
        body.proxy_urls.some(x => { try { const u = new URL(String(x)); return !['http:','https:','socks5:','socks5h:'].includes(u.protocol) || !u.hostname; } catch { return true; } })) return error('Invalid proxy pool', 400);

    await pool.query(`UPDATE system_settings SET filter_role_based_emails=$1,reacher_enabled=$2,
      reacher_endpoint_url=$3,enrichment_provider=$4,searxng_endpoint_url=$5,smolagents_endpoint_url=$6,
      enrichment_concurrency=$7,enrichment_min_delay_seconds=$8,enrichment_max_jitter_seconds=$9,
      enrichment_daily_request_cap=$10,enrichment_searxng_engines=$11,enrichment_retry_limit=$12,
      enrichment_timeout_seconds=$13,proxy_urls=ARRAY[]::TEXT[],proxy_urls_enc=CASE WHEN cardinality($14::TEXT[]) > 0 THEN $15 ELSE proxy_urls_enc END,updated_at=NOW() WHERE id=1`,[
      body.filter_role_based_emails,body.reacher_enabled,body.reacher_enabled?body.reacher_endpoint_url:null,
      body.enrichment_provider,body.searxng_endpoint_url,body.smolagents_endpoint_url,
      body.enrichment_concurrency,body.enrichment_min_delay_seconds,body.enrichment_max_jitter_seconds,
      body.enrichment_daily_request_cap,body.enrichment_searxng_engines,body.enrichment_retry_limit,
      body.enrichment_timeout_seconds,body.proxy_urls,body.proxy_urls.length ? encryptSecret(JSON.stringify(body.proxy_urls)) : null
    ]);
    let searxngResult: { written: boolean; restarted: boolean };
    try { searxngResult = await syncSearxngConfig(pool); }
    catch { return error('Settings saved, but SearXNG configuration sync failed', 503); }
    return NextResponse.json({ saved: true, proxyCount: body.proxy_urls.length, searxngConfigSynced: searxngResult.written, searxngReloaded: searxngResult.restarted }, { status: searxngResult.restarted ? 200 : 503, headers: noStore });
  } catch { return error('Unable to save enrichment settings', 500); }
  finally { await pool.end(); }
}
