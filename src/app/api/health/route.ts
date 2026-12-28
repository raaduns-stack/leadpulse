import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';

export const runtime = 'nodejs';

export async function GET() {
  let pool;
  try {
    pool = createDatabasePool();
    await pool.query('SELECT 1');
    return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  } finally {
    await pool?.end();
  }
}
