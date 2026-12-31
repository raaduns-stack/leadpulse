import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';
import { authenticateRequest } from '../../../../auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  let pool;
  try {
    pool = createDatabasePool();
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const result = await pool.query(`
      SELECT
        (SELECT COUNT(*)::bigint FROM client_record_claims WHERE status = 'unclaimed') AS claims_ready,
        (SELECT COUNT(*)::bigint FROM client_record_claims WHERE status = 'leased') AS active_leases,
        (SELECT COUNT(*)::bigint FROM extracted_emails WHERE status IN ('valid', 'enriched')) AS valid_leads,
        (SELECT COUNT(*)::bigint FROM seed_urls WHERE status = 'pending') AS pending_seeds,
        (SELECT COUNT(*)::bigint FROM keyword_campaigns WHERE is_active = TRUE) AS active_campaigns,
        (SELECT COUNT(*)::bigint FROM suppression_list) AS suppressed_targets
    `);
    const row = result.rows[0];
    return NextResponse.json({
      claimsReady: Number(row.claims_ready),
      activeLeases: Number(row.active_leases),
      validLeads: Number(row.valid_leads),
      pendingSeeds: Number(row.pending_seeds),
      activeCampaigns: Number(row.active_campaigns),
      suppressedTargets: Number(row.suppressed_targets),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Dashboard data unavailable' }, { status: 503 });
  } finally {
    await pool?.end();
  }
}
