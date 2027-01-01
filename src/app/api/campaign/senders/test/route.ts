import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { isSameOriginRequest } from '../../../../../csrf';
import { createDatabasePool } from '../../../../../db';
import { dispatchMessage, reserveSender, failReservation } from '../../../../../campaign/senderRelay';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  let reservation: Awaited<ReturnType<typeof reserveSender>> = null;
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const body = await request.json() as { senderId?: unknown; recipient?: unknown };
    const rawSenderId = typeof body.senderId === 'number' ? String(body.senderId) : typeof body.senderId === 'string' ? body.senderId.trim() : '';
    const senderIdText = String(body.senderId ?? '').trim();
    const recipient = typeof body.recipient === 'string' ? body.recipient.trim() : '';
    if (!/^\d+$/.test(senderIdText)) return NextResponse.json({ error: 'Sender ID is missing or invalid' }, { status: 400 });
    const senderId = Number(senderIdText);
    if (!Number.isSafeInteger(senderId) || senderId < 1) return NextResponse.json({ error: 'Sender ID is outside the supported range' }, { status: 400 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return NextResponse.json({ error: 'Enter a valid test recipient email address' }, { status: 400 });
    reservation = await reserveSender(pool, recipient, `test-${randomUUID()}`, null, senderId);
    if (!reservation) return NextResponse.json({ error: 'Sender is suppressed, inactive, over quota or cooling down' }, { status: 409 });
    const messageId = await dispatchMessage(pool, reservation, { to: body.recipient, subject: 'LeadPulse sender connection test', text: 'This is a test message from your LeadPulse sender configuration.' });
    return NextResponse.json({ success: true, messageId });
  } catch {
    if (reservation) await failReservation(pool, reservation.id, 'connection_test_failed').catch(() => undefined);
    return NextResponse.json({ error: 'Sender connection test failed' }, { status: 502 });
  } finally { await pool.end(); }
}
