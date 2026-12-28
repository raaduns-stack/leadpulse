import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let pool;
  try {
    pool = createDatabasePool();
    const result = await pool.query('SELECT EXISTS (SELECT 1 FROM users) AS initialized');
    return NextResponse.json({ initialized: result.rows[0].initialized }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Setup status unavailable' }, { status: 503 });
  } finally {
    await pool?.end();
  }
}
