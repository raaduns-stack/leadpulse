import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';
import { isDatabaseReady } from '../../../readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Readiness verifies PostgreSQL access and the required auth/rate-limit schema.
export async function GET() {
  let pool;
  try {
    pool = createDatabasePool();
    if (!(await isDatabaseReady(pool))) {
      return NextResponse.json({ status: 'not_ready' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ status: 'ready' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ status: 'not_ready' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool?.end();
  }
}
