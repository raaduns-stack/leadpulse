import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';
import { createKeywordCampaign, runKeywordCampaign } from '../../../../../discovery/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({error:'Unauthorized'},{status:401});
    if (user.role !== 'admin') return NextResponse.json({error:'Forbidden'},{status:403});
    const result = await pool.query(
      'SELECT id, keyword, country_code, schedule_type, is_active, last_run_at, urls_discovered FROM keyword_campaigns ORDER BY id DESC LIMIT 200',
    );
    return NextResponse.json(result.rows,{headers:{'Cache-Control':'no-store'}});
  } catch { return NextResponse.json({error:'Unable to load keyword campaigns'},{status:500}); }
  finally { await pool.end(); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({error:'Forbidden'},{status:403});
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({error:'Unauthorized'},{status:401});
    if (user.role !== 'admin') return NextResponse.json({error:'Forbidden'},{status:403});
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({error:'Invalid body'},{status:400});
    const input = body as Record<string,unknown>;
    if (input.action === 'run') {
      if (!Number.isSafeInteger(input.id) || Number(input.id) < 1) return NextResponse.json({error:'A valid campaign id is required'},{status:400});
      return NextResponse.json(await runKeywordCampaign(pool, Number(input.id)),{headers:{'Cache-Control':'no-store'}});
    }
    const id = await createKeywordCampaign(pool,{
      keyword:typeof input.keyword === 'string' ? input.keyword : '',
      countryCode:typeof input.country_code === 'string' ? input.country_code : undefined,
      scheduleType:input.schedule_type === 'daily' ? 'daily' : 'once',
    });
    return NextResponse.json({id},{status:201});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to process campaign';
    return NextResponse.json({error:message},{status:400});
  } finally { await pool.end(); }
}
