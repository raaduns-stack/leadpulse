import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const pool = createDatabasePool();
  try {
    const result = await pool.query('SELECT EXISTS (SELECT 1 FROM users) AS initialized');
    return NextResponse.json({ initialized: result.rows[0].initialized });
  } catch {
    return NextResponse.json({ error: 'Setup status unavailable' }, { status: 503 });
  } finally {
    await pool.end();
  }
}
