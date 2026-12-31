import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Administrator access required' }, { status: 403 });
    let body: unknown;
    try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON request' }, { status: 400 }); }
    const enabled = (body as { enabled?: unknown } | null)?.enabled;
    if (typeof enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be a boolean' }, { status: 400 });
    const result = await pool.query(
      `UPDATE system_settings
       SET serper_enabled = $1,
           serper_paused = CASE WHEN $1 THEN FALSE ELSE serper_paused END,
           serper_pause_reason = CASE WHEN $1 THEN NULL ELSE serper_pause_reason END,
           updated_at = NOW()
       WHERE id = 1 AND ($1 = FALSE OR (
         serper_api_key_enc IS NOT NULL
         AND (serper_daily_spend_cap = 0 OR serper_cost_per_request > 0)
       ))
       RETURNING serper_enabled, serper_paused`,
      [enabled],
    );
    if (!result.rowCount) {
      const check = await pool.query('SELECT serper_api_key_enc IS NOT NULL AS key_saved, serper_daily_spend_cap, serper_cost_per_request FROM system_settings WHERE id=1');
      const current = check.rows[0];
      if (!current?.key_saved) return NextResponse.json({ error: 'Save a Serper API key before enabling searches.' }, { status: 400 });
      if (Number(current.serper_daily_spend_cap) > 0 && Number(current.serper_cost_per_request) <= 0) {
        return NextResponse.json({ error: 'Configure the provider request cost before enabling a positive daily spend cap.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'System settings are not initialized.' }, { status: 409 });
    }
    return NextResponse.json({ saved: true, serper_enabled: result.rows[0].serper_enabled, serper_paused: result.rows[0].serper_paused });
  } catch {
    return NextResponse.json({ error: 'Unable to update Serper execution state' }, { status: 500 });
  } finally {
    await pool.end();
  }
}
