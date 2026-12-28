import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db.js';

export const runtime = 'nodejs';

export async function GET() {
  const pool = createDatabasePool();
  try {
    await pool.query('SELECT 1');
    return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  } finally {
    await pool.end();
  }
}
