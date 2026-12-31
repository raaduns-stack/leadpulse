import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { createDatabasePool } from '../db.ts';
import { reserveSender, dispatchMessage, failReservation } from './senderRelay.ts';

const host = process.env.RELAY_HOST ?? '127.0.0.1';
const port = Number(process.env.RELAY_PORT ?? 2525);
if (host !== '127.0.0.1' && host !== '::1') throw new Error('SMTP relay must bind to loopback');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid relay port');
const pool = createDatabasePool();

const server = new SMTPServer({
  name: 'leadpulse-sender-relay',
  banner: 'LeadPulse campaign relay',
  disabledCommands: ['AUTH', 'STARTTLS', 'VRFY'],
  authOptional: true,
  size: 15 * 1024 * 1024,
  onMailFrom(_address, _session, callback) { callback(); },
  onRcptTo(_address, _session, callback) { callback(); },
  async onData(stream, session, callback) {
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const parsed = await simpleParser(Buffer.concat(chunks), { skipHtmlToText: true, skipTextToHtml: true });
      const recipients = session.envelope.rcptTo.map(item => item.address.toLowerCase());
      if (recipients.length !== 1 || !recipients[0]) return callback(new Error('550 Exactly one recipient is required per relay transaction'));
      const to = recipients[0];
      const idempotencyKey = String(parsed.messageId ?? '').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 128);
      if (idempotencyKey.length < 8) return callback(new Error('550 Message-ID is required'));
      const rawCampaignId = parsed.headers.get('x-listmonk-campaign-id');
      const campaignId = rawCampaignId && /^\d+$/.test(String(rawCampaignId)) ? Number(rawCampaignId) : null;
      const reservation = await reserveSender(pool, to, idempotencyKey, campaignId);
      if (!reservation) return callback(new Error('451 No eligible sender or recipient suppressed; retry later'));
      try {
        await dispatchMessage(pool, reservation, {
          to, subject: parsed.subject ?? '(no subject)', text: parsed.text || undefined,
          html: typeof parsed.html === 'string' ? parsed.html : undefined,
          replyTo: parsed.replyTo?.value?.[0]?.address,
        });
        callback();
      } catch (error) {
        await failReservation(pool, reservation.id, error instanceof Error ? error.name : 'dispatch_error');
        callback(new Error('451 Sender dispatch failed; retry later'));
      }
    } catch {
      callback(new Error('451 Message could not be processed'));
    }
  },
});

server.on('error', () => { process.exitCode = 1; });
server.listen(port, host);
const shutdown = () => { server.close(() => { void pool.end().finally(() => process.exit(0)); }); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
