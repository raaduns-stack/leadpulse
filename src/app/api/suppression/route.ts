import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';
import { processFeedback, verifyWebhookSignature } from '../../../campaign/senderRelay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const secret = process.env.LISTMONK_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'Webhook is not configured' }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 32_768) return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  if (!verifyWebhookSignature(raw, request.headers.get('x-leadpulse-signature'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 });
  const event = body as Record<string, unknown>;
  const type = event.type;
  if (!['reply', 'hard_bounce', 'unsubscribe', 'complaint'].includes(String(type)) || typeof event.email !== 'string' || typeof event.event_id !== 'string' || event.event_id.length > 255) {
    return NextResponse.json({ error: 'Invalid feedback event' }, { status: 400 });
  }
  const campaignId = event.campaign_id === undefined ? undefined : Number(event.campaign_id);
  if (campaignId !== undefined && (!Number.isSafeInteger(campaignId) || campaignId < 1)) return NextResponse.json({ error: 'Invalid campaign ID' }, { status: 400 });
  const pool = createDatabasePool();
  try {
    const processed = await processFeedback(pool, { eventId: event.event_id, email: event.email, type: type as 'reply'|'hard_bounce'|'unsubscribe'|'complaint', campaignId, metadata: { source: 'listmonk_webhook' } });
    return NextResponse.json({ accepted: true, duplicate: !processed }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Feedback event could not be processed' }, { status: 503 });
  } finally { await pool.end(); }
}
