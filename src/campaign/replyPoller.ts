import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { createDatabasePool } from '../db.ts';
import { decryptSecret } from '../security.ts';
import { processFeedback } from './senderRelay.ts';

const pool = createDatabasePool();
const intervalMs = Number(process.env.REPLY_POLLER_INTERVAL_MS ?? 60_000);
if (!Number.isInteger(intervalMs) || intervalMs < 15_000) throw new Error('Invalid reply poll interval');
let stopping = false;

async function pollSender(sender: Record<string, unknown>) {
  if (!sender.imap_host || !sender.imap_user || !sender.imap_pass_enc) return;
  const client = new ImapFlow({
    host: String(sender.imap_host), port: Number(sender.imap_port ?? 993), secure: sender.imap_secure !== false,
    auth: { user: String(sender.imap_user), pass: decryptSecret(String(sender.imap_pass_enc)) },
    logger: false, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      if (!Array.isArray(uids)) return;
      for (const uid of uids.slice(-100)) {
        const message = await client.fetchOne(uid, { source: true, uid: true }, { uid: true });
        if (typeof message === 'boolean' || !message.source) continue;
        const parsed = await simpleParser(message.source);
        const fromField = Array.isArray(parsed.from) ? parsed.from[0] : parsed.from;
        const from = fromField?.value?.[0]?.address?.toLowerCase();
        if (!from || from === String(sender.sender_email).toLowerCase()) {
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
          continue;
        }
        const isBounce = /mailer-daemon|postmaster/i.test(from) || Boolean(parsed.headers.get('x-failed-recipients')) || /delivery status notification|undelivered mail/i.test(parsed.subject ?? '');
        const referencedId = typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : null;
        const candidates = isBounce
          ? [...new Set((`${parsed.headers.get('x-failed-recipients') ?? ''}\n${parsed.text ?? ''}`).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])].map(value => value.toLowerCase())
          : [from];
        const matched = await pool.query(
          `SELECT recipient_email,campaign_id FROM sender_send_logs
            WHERE sender_id=$1 AND (($2::text IS NOT NULL AND provider_message_id=$2) OR recipient_email=ANY($3::text[]))
            ORDER BY sent_at DESC LIMIT 1`,
          [sender.id, referencedId, candidates],
        );
        if (matched.rowCount) {
          const recipient = String(matched.rows[0].recipient_email).toLowerCase();
          const campaignId = matched.rows[0].campaign_id ? Number(matched.rows[0].campaign_id) : undefined;
          await processFeedback(pool, {
            eventId: `imap:${sender.id}:${uid}`, email: recipient,
            type: isBounce ? 'hard_bounce' : 'reply', campaignId,
            metadata: { source: 'imap', sender_id: sender.id, uid, in_reply_to: referencedId },
          });
        }
        await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
      }
    } finally { lock.release(); }
  } finally { await client.logout().catch(() => undefined); }
}

async function run() {
  const senders = await pool.query(`SELECT id,sender_email,imap_host,imap_port,imap_secure,imap_user,imap_pass_enc FROM campaign_senders WHERE is_active=TRUE AND imap_host IS NOT NULL AND imap_user IS NOT NULL AND imap_pass_enc IS NOT NULL`);
  for (const sender of senders.rows) {
    if (stopping) break;
    await pollSender(sender).catch(() => undefined);
  }
}

async function main() {
  while (!stopping) {
    await run().catch(() => undefined);
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, intervalMs);
      process.once('SIGTERM', () => { stopping = true; clearTimeout(timer); resolve(); });
    });
  }
  await pool.end();
}
process.on('SIGINT', () => { stopping = true; });
void main().catch(() => { process.exitCode = 1; });
