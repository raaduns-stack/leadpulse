import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const [settings, claims, seeds, campaigns, workers] = await Promise.all([
      pool.query(`SELECT discovery_enabled,discovery_dry_run,discovery_website_mode,serper_enabled,
        serper_paused,serper_pause_reason,serper_requests_today,serper_spend_today,
        serper_daily_request_cap,serper_daily_spend_cap FROM system_settings WHERE id=1`),
      pool.query(`SELECT status,COUNT(*)::bigint AS count,COALESCE(SUM(retry_count),0)::bigint AS retries
        FROM client_record_claims GROUP BY status`),
      pool.query(`SELECT discovery_source,COUNT(*)::bigint AS count,
        MAX(created_at) AS latest_seed FROM seed_urls GROUP BY discovery_source`),
      pool.query(`SELECT COUNT(*)::bigint AS total,COUNT(*) FILTER (WHERE is_active)::bigint AS active,
        COALESCE(SUM(urls_discovered),0)::bigint AS urls_discovered,MAX(last_run_at) AS latest_run
        FROM keyword_campaigns`),
      pool.query(`SELECT worker_id,status,started_at,last_heartbeat_at,last_batch_at,last_batch_claimed,
        total_processed,total_suppressed,total_failed,total_expired_reaped,last_error
        FROM discovery_worker_runs ORDER BY last_heartbeat_at DESC LIMIT 10`),
    ]);
    return NextResponse.json({
      settings: settings.rows[0] ?? null,
      claims: claims.rows,
      seeds: seeds.rows,
      campaigns: campaigns.rows[0] ?? null,
      workers: workers.rows,
      sampledAt: new Date().toISOString(),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load discovery telemetry' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
