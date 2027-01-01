import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { decryptSecret } from '../security.ts';

export type ProviderType = 'custom_smtp' | 'google_apps_script';
export interface SenderReservation {
  id: string; idempotencyKey: string; senderId: string; providerType: ProviderType;
  senderName: string; senderEmail: string; replyToEmail: string | null; smtpHost: string | null; smtpPort: number;
  smtpSecure: boolean; smtpUser: string | null; smtpPassword: string | null;
  appsScriptUrl: string | null; appsScriptSecret: string | null; campaignId: number | null;
}
export interface OutboundMessage { to: string; subject: string; text?: string; html?: string; replyTo?: string; cc?: string; bcc?: string; }

function normalizedEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid recipient email');
  return email;
}

/** Locks a sender, checks rolling quota and suppression, and persists a reservation atomically. */
export async function reserveSender(pool: Pool, recipient: string, idempotencyKey: string, campaignId: number | null = null, preferredSenderId: number | null = null): Promise<SenderReservation | null> {
  const email = normalizedEmail(recipient);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) throw new Error('Invalid idempotency key');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(`SELECT r.id,r.status,r.expires_at FROM sender_send_reservations r WHERE r.idempotency_key=$1 FOR UPDATE`, [idempotencyKey]);
    if (existing.rowCount && ['sent','dispatching','uncertain'].includes(existing.rows[0].status)) {
      await client.query('COMMIT');
      if (existing.rows[0].status === 'sent') return null;
      throw new Error('Dispatch outcome is in-flight or uncertain; automatic resend is blocked');
    }
    if (existing.rowCount && existing.rows[0].status === 'reserved' && new Date(existing.rows[0].expires_at).getTime() > Date.now()) throw new Error('Dispatch idempotency key is already reserved');
    const retryReservationId: string | null = existing.rowCount ? String(existing.rows[0].id) : null;
    const blocked = await client.query(`SELECT 1 FROM suppression_list WHERE lower(email)=$1 OR lower(domain)=split_part($1,'@',2) LIMIT 1`, [email]);
    if (blocked.rowCount) { await client.query('COMMIT'); return null; }
    const candidates = await client.query(`
      SELECT s.*, EXTRACT(EPOCH FROM (NOW()-s.last_reserved_at)) AS elapsed_seconds,
        (SELECT COUNT(*) FROM sender_send_logs l WHERE l.sender_id=s.id AND l.sent_at >= NOW()-INTERVAL '24 hours') AS sent_24h,
        (SELECT COUNT(*) FROM sender_send_reservations r WHERE r.sender_id=s.id AND r.status IN ('reserved','dispatching','uncertain') AND r.reserved_at>=NOW()-INTERVAL '24 hours') AS reserved_24h
      FROM campaign_senders s WHERE s.is_active=TRUE AND s.health_status='healthy' AND ($1::bigint IS NULL OR s.id=$1)
      ORDER BY s.last_sent_at ASC NULLS FIRST,s.id ASC FOR UPDATE OF s SKIP LOCKED`, [preferredSenderId]);
    for (const s of candidates.rows) {
      const jitter = s.max_jitter_seconds > 0 ? Math.floor(Math.random()*(s.max_jitter_seconds+1)) : 0;
      if (Number(s.sent_24h)+Number(s.reserved_24h) >= Number(s.daily_limit)) continue;
      if (s.elapsed_seconds !== null && Number(s.elapsed_seconds) < Number(s.min_delay_seconds)+jitter) continue;
      const id = retryReservationId ?? randomUUID();
      if (retryReservationId) {
        await client.query(`UPDATE sender_send_reservations SET sender_id=$2,recipient_email=$3,reserved_at=NOW(),expires_at=NOW()+INTERVAL '10 minutes',status='reserved',completed_at=NULL,campaign_id=$4 WHERE id=$1`, [id,s.id,email,campaignId]);
      } else {
        await client.query(`INSERT INTO sender_send_reservations(id,sender_id,recipient_email,idempotency_key,expires_at,campaign_id) VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes',$5)`,[id,s.id,email,idempotencyKey,campaignId]);
      }
      await client.query('UPDATE campaign_senders SET last_reserved_at=NOW(),updated_at=NOW() WHERE id=$1',[s.id]);
      await client.query('COMMIT');
      return { id,idempotencyKey,senderId:String(s.id),providerType:s.provider_type,senderName:s.sender_name,senderEmail:s.sender_email,replyToEmail:s.reply_to_email ?? null,
        smtpHost:s.smtp_host,smtpPort:s.smtp_port,smtpSecure:s.smtp_secure,smtpUser:s.smtp_user,
        smtpPassword:s.smtp_pass_enc?decryptSecret(s.smtp_pass_enc):null,
        appsScriptUrl:s.apps_script_url_enc?decryptSecret(s.apps_script_url_enc):null,
        appsScriptSecret:s.apps_script_secret_enc?decryptSecret(s.apps_script_secret_enc):null,campaignId };
    }
    await client.query('COMMIT'); return null;
  } catch (error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
  finally { client.release(); }
}

export async function completeReservation(pool: Pool, reservation: SenderReservation, providerMessageId: string | null): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`UPDATE sender_send_reservations SET status='sent',completed_at=NOW() WHERE id=$1 AND status='reserved' AND expires_at>NOW() RETURNING sender_id,recipient_email,idempotency_key,campaign_id`,[reservation.id]);
    if (!result.rowCount) throw new Error('Sender reservation expired or already completed');
    const row=result.rows[0];
    await client.query(`INSERT INTO sender_send_logs(sender_id,recipient_email,idempotency_key,provider_message_id,campaign_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(idempotency_key) DO NOTHING`,[row.sender_id,row.recipient_email,row.idempotency_key,providerMessageId,row.campaign_id]);
    await client.query(`UPDATE campaign_senders SET last_sent_at=NOW(),last_error=NULL,health_status='healthy',updated_at=NOW() WHERE id=$1`,[row.sender_id]);
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
  finally { client.release(); }
}
export async function failReservation(pool: Pool, reservationId: string, errorCode: string): Promise<void> {
  await pool.query(`UPDATE sender_send_reservations SET
    status=CASE WHEN status='dispatching' THEN 'uncertain' ELSE 'failed' END,
    last_error_code=$2,completed_at=NOW() WHERE id=$1 AND status IN ('reserved','dispatching')`,[reservationId,errorCode.slice(0,100)]);
  await pool.query(`UPDATE campaign_senders SET last_error=$2,updated_at=NOW() WHERE id=(SELECT sender_id FROM sender_send_reservations WHERE id=$1)`,[reservationId,errorCode.slice(0,200)]);
}

export async function dispatchMessage(pool: Pool, reservation: SenderReservation, message: OutboundMessage): Promise<string | null> {
  const client = await pool.connect();
  let transport: { close(): void } | undefined;
  let lockHeld = false;
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [message.to.toLowerCase()]);
    lockHeld = true;
    await client.query('BEGIN');
    const state = await client.query(`SELECT status,expires_at FROM sender_send_reservations WHERE id=$1 FOR UPDATE`, [reservation.id]);
    if (!state.rowCount || state.rows[0].status !== 'reserved' || new Date(state.rows[0].expires_at).getTime() <= Date.now()) throw new Error('Sender reservation expired or already used');
    const blocked = await client.query(`SELECT 1 FROM suppression_list WHERE lower(email)=$1 OR lower(domain)=split_part($1,'@',2) LIMIT 1`, [message.to.toLowerCase()]);
    if (blocked.rowCount) {
      await client.query(`UPDATE sender_send_reservations SET status='failed',completed_at=NOW(),last_error_code='suppressed' WHERE id=$1 AND status='reserved'`, [reservation.id]);
      await client.query('COMMIT');
      throw new Error('Recipient suppressed immediately before dispatch');
    }
    await client.query(`UPDATE sender_send_reservations SET status='dispatching',dispatch_started_at=NOW() WHERE id=$1 AND status='reserved'`, [reservation.id]);
    await client.query('COMMIT');
    let providerMessageId: string | null = null;
    if (reservation.providerType === 'google_apps_script') {
      if (!reservation.appsScriptUrl || !reservation.appsScriptSecret) throw new Error('Apps Script sender is not configured');
      // Google Apps Script Web Apps commonly use the legacy plain-text contract:
      // { secret, to, subject, body, senderName, replyTo }. Keep that contract
      // explicit; do not require the script to understand LeadPulse's text/html fields.
      const plainText = message.text ?? '';
      const payload = {
        secret: reservation.appsScriptSecret,
        to: message.to,
        subject: message.subject,
        body: plainText,
        senderName: reservation.senderName,
        replyTo: message.replyTo || reservation.replyToEmail || reservation.senderEmail,
        ...(message.cc ? { cc: message.cc } : {}),
        ...(message.bcc ? { bcc: message.bcc } : {}),
      };
      const response = await fetch(reservation.appsScriptUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      const responseText = await response.text();
      if (!response.ok) throw new Error(`Apps Script dispatch failed with HTTP ${response.status}: ${responseText.slice(0, 500)}`);
      let body: { status?: string; message?: string; messageId?: string };
      try { body = JSON.parse(responseText) as typeof body; }
      catch { throw new Error(`Apps Script returned non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 300)}`); }
      if (body.status?.toLowerCase() !== 'success') {
        const reason = body.message || body.status || 'missing success status';
        throw new Error(`Apps Script rejected dispatch (HTTP ${response.status}): ${reason.slice(0, 500)}`);
      }
      providerMessageId = body.messageId ?? null;
    } else {
      if (!reservation.smtpHost || !reservation.smtpUser || !reservation.smtpPassword) throw new Error('SMTP sender is not configured');
      const nodemailer = await import('nodemailer');
      const smtp = nodemailer.createTransport({ host: reservation.smtpHost, port: reservation.smtpPort, secure: reservation.smtpSecure, auth: { user: reservation.smtpUser, pass: reservation.smtpPassword }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
      transport = smtp;
      const info = await smtp.sendMail({ from: `\"${reservation.senderName}\" <${reservation.senderEmail}>`, to: message.to, replyTo: message.replyTo || reservation.replyToEmail || reservation.senderEmail, subject: message.subject, text: message.text, html: message.html });
      providerMessageId = info.messageId ?? null;
    }
    await client.query('BEGIN');
    const completed = await client.query(`UPDATE sender_send_reservations SET status='sent',completed_at=NOW(),last_error_code=NULL WHERE id=$1 AND status='dispatching' RETURNING sender_id,recipient_email,idempotency_key,campaign_id`, [reservation.id]);
    if (!completed.rowCount) throw new Error('Reservation changed during provider dispatch; reconcile provider delivery before retrying');
    const row = completed.rows[0];
    await client.query(`INSERT INTO sender_send_logs(sender_id,recipient_email,idempotency_key,provider_message_id,campaign_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(idempotency_key) DO NOTHING`, [row.sender_id,row.recipient_email,row.idempotency_key,providerMessageId,row.campaign_id]);
    await client.query(`UPDATE campaign_senders SET last_sent_at=NOW(),last_error=NULL,health_status='healthy',updated_at=NOW() WHERE id=$1`, [row.sender_id]);
    await client.query('COMMIT');
    return providerMessageId;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    await pool.query(`UPDATE sender_send_reservations SET status='uncertain',completed_at=NOW(),
      last_error_code=$2 WHERE id=$1 AND status='dispatching'`,
      [reservation.id,error instanceof Error ? error.name.slice(0,100) : 'dispatch_error']).catch(() => undefined);
    throw error;
  } finally {
    transport?.close();
    if (lockHeld) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [message.to.toLowerCase()]).catch(() => undefined);
    client.release();
  }
}

export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const actual=Buffer.from(signature,'hex'); const expected=createHmac('sha256',secret).update(rawBody).digest();
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}

export async function processFeedback(pool: Pool, event: {eventId:string;email:string;type:'reply'|'hard_bounce'|'unsubscribe'|'complaint';campaignId?:number;metadata?:Record<string,unknown>}): Promise<boolean> {
  const email = normalizedEmail(event.email);
  const client: PoolClient = await pool.connect();
  let feedbackId: number;
  let duplicate = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const inserted = await client.query(
      `INSERT INTO campaign_feedback_events(provider_event_id,recipient_email,event_type,campaign_id,metadata)
       VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(provider_event_id) DO NOTHING RETURNING id`,
      [event.eventId,email,event.type,event.campaignId ?? null,JSON.stringify(event.metadata ?? {})],
    );
    if (inserted.rowCount) {
      feedbackId = Number(inserted.rows[0].id);
      if (event.type === 'hard_bounce' || event.type === 'unsubscribe' || event.type === 'complaint') {
        const reason = event.type === 'hard_bounce' ? 'hard_bounce' : event.type === 'complaint' ? 'complaint' : 'unsubscribe';
        await client.query(
          `INSERT INTO suppression_list(email,reason,source) VALUES($1,$2,'campaign_feedback')
           ON CONFLICT(email) DO UPDATE SET reason=EXCLUDED.reason,source=EXCLUDED.source,added_at=NOW()`, [email,reason],
        );
        if (event.type === 'hard_bounce') await client.query(
          `UPDATE extracted_emails SET status='invalid',error_message='Hard bounce reported by campaign feedback',updated_at=NOW() WHERE lower(email)=$1`, [email],
        );
      }
    } else {
      const existing = await client.query(`SELECT id,processed_at FROM campaign_feedback_events WHERE provider_event_id=$1`, [event.eventId]);
      if (!existing.rowCount) throw new Error('Feedback idempotency record disappeared');
      feedbackId = Number(existing.rows[0].id);
      duplicate = true;
      if (existing.rows[0].processed_at) { await client.query('COMMIT'); return false; }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }

  if (event.type === 'hard_bounce' || event.type === 'unsubscribe' || event.type === 'complaint') {
    await syncListmonkSuppression(email, event.type);
  }
  if (event.campaignId) await pauseListmonkCampaign(event.campaignId);
  await pool.query('UPDATE campaign_feedback_events SET processed_at=NOW() WHERE id=$1 AND processed_at IS NULL', [feedbackId]);
  return !duplicate;
}

/** Keep Listmonk's own subscriber state aligned with LeadPulse suppression. */
async function syncListmonkSuppression(email: string, type: 'hard_bounce'|'unsubscribe'|'complaint'): Promise<void> {
  const base = process.env.LISTMONK_URL;
  const username = process.env.LISTMONK_API_USER;
  const token = process.env.LISTMONK_API_TOKEN;
  if (!base || !username || !token) throw new Error('Listmonk API credentials are not configured');
  const auth = `Basic ${Buffer.from(`${username}:${token}`).toString('base64')}`;
  const url = new URL('/api/subscribers', base);
  url.searchParams.set('search', email);
  url.searchParams.set('per_page', '100');
  const lookup = await fetch(url, { headers: { authorization: auth }, signal: AbortSignal.timeout(15000) });
  if (!lookup.ok) throw new Error(`Listmonk subscriber lookup failed with HTTP ${lookup.status}`);
  const payload = await lookup.json() as { data?: { results?: Array<{id:number;email:string}> } };
  const subscriber = payload.data?.results?.find(item => item.email?.toLowerCase() === email);
  if (!subscriber) return;
  const endpoint = type === 'hard_bounce' || type === 'complaint'
    ? `/api/subscribers/${subscriber.id}/blocklist`
    : `/api/subscribers/${subscriber.id}`;
  const response = await fetch(new URL(endpoint, base), {
    method: type === 'hard_bounce' || type === 'complaint' ? 'PUT' : 'PATCH',
    headers: { authorization: auth, 'content-type': 'application/json' },
    ...(type === 'unsubscribe' ? { body: JSON.stringify({ status: 'disabled' }) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Listmonk suppression update failed with HTTP ${response.status}`);
}


/** Pause an active Listmonk campaign using its documented status API. */
export async function pauseListmonkCampaign(campaignId: number): Promise<void> {
  if (!Number.isSafeInteger(campaignId) || campaignId < 1) throw new Error('Invalid Listmonk campaign ID');
  const base = process.env.LISTMONK_URL;
  const username = process.env.LISTMONK_API_USER;
  const token = process.env.LISTMONK_API_TOKEN;
  if (!base || !username || !token) throw new Error('Listmonk API credentials are not configured');
  const url = new URL(`/api/campaigns/${campaignId}/status`, base);
  const auth = Buffer.from(`${username}:${token}`).toString('base64');
  const response = await fetch(url, { method: 'PUT', headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'paused' }), signal: AbortSignal.timeout(15000) });
  if (response.status === 400 || response.status === 404) {
    const body = await response.json().catch(() => ({})) as { message?: string };
    if (response.status === 400 && /not running|status/i.test(body.message ?? '')) return;
  }
  if (!response.ok) throw new Error(`Listmonk campaign pause failed with HTTP ${response.status}`);
}
