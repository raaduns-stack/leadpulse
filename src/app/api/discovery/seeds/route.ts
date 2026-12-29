import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';
import { addBulkSeeds } from '../../../../../discovery/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error:'Forbidden' }, { status:403 });
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error:'Unauthorized' }, { status:401 });
    if (user.role !== 'admin') return NextResponse.json({ error:'Forbidden' }, { status:403 });
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error:'Invalid body' }, { status:400 });
    const urls = (body as Record<string,unknown>).urls;
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > 1000 || urls.some(v => typeof v !== 'string' || v.length > 2048)) {
      return NextResponse.json({ error:'urls must contain 1-1000 URL strings (max 2048 chars each)' }, { status:400 });
    }
    const result = await addBulkSeeds(pool, urls as string[]);
    return NextResponse.json(result, { headers:{'Cache-Control':'no-store'} });
  } catch {
    return NextResponse.json({ error:'Unable to insert bulk seeds' }, { status:500 });
  } finally { await pool.end(); }
}
