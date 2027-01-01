import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { isSameOriginRequest } from '../../../../csrf';
import { createDatabasePool } from '../../../../db';
import { encryptSecret } from '../../../../security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function adminStatus(request: NextRequest, pool: ReturnType<typeof createDatabasePool>) {
  const user = await authenticateRequest(pool, request.headers.get('cookie'));
  return !user ? 401 : user.role === 'admin' ? 0 : 403;
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    const result = await pool.query(`SELECT id,label,sender_name,sender_email,reply_to_email,provider_type,smtp_host,smtp_port,smtp_secure,smtp_user,
      (smtp_pass_enc IS NOT NULL) AS smtp_password_configured,apps_script_url_enc IS NOT NULL AS apps_script_configured,
      (SELECT COUNT(*)::int FROM sender_send_logs l WHERE l.sender_id=campaign_senders.id AND l.sent_at >= NOW()-INTERVAL '24 hours') AS sent_24h,
      imap_host,imap_port,imap_secure,imap_user,imap_pass_enc IS NOT NULL AS imap_password_configured,
      daily_limit,min_delay_seconds,max_jitter_seconds,is_active,health_status,last_sent_at,last_error
      FROM campaign_senders ORDER BY id`);
    return NextResponse.json({ senders: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load sender accounts' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally { await pool.end(); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    const body = await request.json() as Record<string, unknown>;
    const provider = body.providerType;
    if (!['custom_smtp', 'google_apps_script'].includes(String(provider)) || typeof body.label !== 'string' || !body.label.trim() || body.label.length > 120 || typeof body.senderName !== 'string' || !body.senderName.trim() || body.senderName.length > 255 || !validEmail(body.senderEmail)) {
      return NextResponse.json({ error: 'Invalid sender details' }, { status: 400 });
    }
    const replyToEmail = body.replyToEmail == null || body.replyToEmail === '' ? null : body.replyToEmail;
    if (replyToEmail !== null && !validEmail(replyToEmail)) return NextResponse.json({ error: 'Invalid Reply-To email' }, { status: 400 });
    const dailyLimit = Number(body.dailyLimit ?? 100), minDelay = Number(body.minDelaySeconds ?? 45), jitter = Number(body.maxJitterSeconds ?? 30);
    if (![dailyLimit, minDelay, jitter].every(Number.isSafeInteger) || dailyLimit < 1 || dailyLimit > 100_000 || minDelay < 0 || minDelay > 86_400 || jitter < 0 || jitter > 86_400) return NextResponse.json({ error: 'Invalid sender quota or pacing settings' }, { status: 400 });
    const smtpHost = typeof body.smtpHost === 'string' ? body.smtpHost.trim() : null;
    const smtpUser = typeof body.smtpUser === 'string' ? body.smtpUser.trim() : null;
    const smtpPassword = typeof body.smtpPassword === 'string' ? body.smtpPassword : null;
    const scriptUrl = typeof body.appsScriptUrl === 'string' ? body.appsScriptUrl.trim() : null;
    const scriptSecret = typeof body.appsScriptSecret === 'string' ? body.appsScriptSecret : null;
    if (provider === 'custom_smtp' && (!smtpHost || !smtpUser || !smtpPassword || smtpHost.length > 255 || smtpUser.length > 255)) return NextResponse.json({ error: 'SMTP host, username and password are required' }, { status: 400 });
    if (provider === 'google_apps_script') {
      try { const url = new URL(scriptUrl ?? ''); if (url.protocol !== 'https:' || url.username || url.password || !scriptSecret) throw new Error(); }
      catch { return NextResponse.json({ error: 'A valid HTTPS Apps Script URL and shared secret are required' }, { status: 400 }); }
    }
    const imapHost = typeof body.imapHost === 'string' && body.imapHost.trim() ? body.imapHost.trim() : null;
    const imapUser = typeof body.imapUser === 'string' && body.imapUser.trim() ? body.imapUser.trim() : null;
    const imapPassword = typeof body.imapPassword === 'string' && body.imapPassword ? body.imapPassword : null;
    if ([imapHost, imapUser, imapPassword].some(Boolean) && !(imapHost && imapUser && imapPassword)) return NextResponse.json({ error: 'IMAP host, username and password must be supplied together' }, { status: 400 });
    if (imapHost && imapHost.length > 255) return NextResponse.json({ error: 'Invalid IMAP host' }, { status: 400 });
    const imapPort = Number(body.imapPort ?? 993);
    if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) return NextResponse.json({ error: 'Invalid IMAP port' }, { status: 400 });
    const smtpPort = Number(body.smtpPort ?? 587);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) return NextResponse.json({ error: 'Invalid SMTP port' }, { status: 400 });
    const result = await pool.query(`INSERT INTO campaign_senders(label,sender_name,sender_email,reply_to_email,provider_type,smtp_host,smtp_port,smtp_secure,smtp_user,smtp_pass_enc,
      apps_script_url_enc,apps_script_secret_enc,imap_host,imap_port,imap_secure,imap_user,imap_pass_enc,daily_limit,min_delay_seconds,max_jitter_seconds)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
      RETURNING id,label,sender_name,sender_email,provider_type,daily_limit,min_delay_seconds,max_jitter_seconds,is_active,health_status`,
      [body.label.trim(),body.senderName.trim(),body.senderEmail.trim().toLowerCase(),replyToEmail ? String(replyToEmail).trim().toLowerCase() : null,provider,smtpHost,smtpPort,body.smtpSecure === true,smtpUser,smtpPassword ? encryptSecret(smtpPassword) : null,
        scriptUrl,scriptSecret ? encryptSecret(scriptSecret) : null,imapHost,imapPort,body.imapSecure !== false,imapUser,imapPassword ? encryptSecret(imapPassword) : null,dailyLimit,minDelay,jitter]);
    return NextResponse.json({ sender: result.rows[0] }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to save sender account' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally { await pool.end(); }
}

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status });
    const body = await request.json() as Record<string, unknown>;
    const senderId = Number(body.senderId);
    if (!Number.isSafeInteger(senderId) || senderId < 1) return NextResponse.json({ error: 'Invalid sender ID' }, { status: 400 });
    if (typeof body.label !== 'string' || !body.label.trim() || body.label.length > 120 || typeof body.senderName !== 'string' || !body.senderName.trim() || body.senderName.length > 255 || !validEmail(body.senderEmail)) return NextResponse.json({ error: 'Invalid sender details' }, { status: 400 });
    const replyToEmail = body.replyToEmail == null || body.replyToEmail === '' ? null : body.replyToEmail;
    if (replyToEmail !== null && !validEmail(replyToEmail)) return NextResponse.json({ error: 'Invalid Reply-To email' }, { status: 400 });
    const dailyLimit = Number(body.dailyLimit ?? 100), minDelay = Number(body.minDelaySeconds ?? 45), jitter = Number(body.maxJitterSeconds ?? 30);
    if (![dailyLimit,minDelay,jitter].every(Number.isSafeInteger) || dailyLimit < 1 || dailyLimit > 100000 || minDelay < 0 || minDelay > 86400 || jitter < 0 || jitter > 86400) return NextResponse.json({ error: 'Invalid sender quota or pacing settings' }, { status: 400 });
    const imapHost = typeof body.imapHost === 'string' && body.imapHost.trim() ? body.imapHost.trim() : null;
    const imapUser = typeof body.imapUser === 'string' && body.imapUser.trim() ? body.imapUser.trim() : null;
    const imapPassword = typeof body.imapPassword === 'string' && body.imapPassword ? body.imapPassword : null;
    if (imapHost && imapHost.length > 255) return NextResponse.json({ error: 'Invalid IMAP host' }, { status: 400 });
    if ((imapHost || imapUser || imapPassword) && !(imapHost && imapUser && (imapPassword || (await pool.query('SELECT imap_pass_enc FROM campaign_senders WHERE id=$1',[senderId])).rows[0]?.imap_pass_enc))) return NextResponse.json({ error: 'IMAP host, username and password must be supplied together' }, { status: 400 });
    const imapPort = Number(body.imapPort ?? 993);
    if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) return NextResponse.json({ error: 'Invalid IMAP port' }, { status: 400 });
    const smtpPassword = typeof body.smtpPassword === 'string' && body.smtpPassword ? encryptSecret(body.smtpPassword) : null;
    const scriptSecret = typeof body.appsScriptSecret === 'string' && body.appsScriptSecret ? encryptSecret(body.appsScriptSecret) : null;
    const scriptUrl = typeof body.appsScriptUrl === 'string' && body.appsScriptUrl.trim() ? body.appsScriptUrl.trim() : null;
    if (scriptUrl) { try { const url=new URL(scriptUrl); if(url.protocol!=='https:' || url.username || url.password) throw new Error(); } catch { return NextResponse.json({error:'Invalid Apps Script URL'},{status:400}); } }
    const result = await pool.query(`UPDATE campaign_senders SET label=$2,sender_name=$3,sender_email=$4,reply_to_email=$5,
      imap_host=$6,imap_port=$7,imap_secure=$8,imap_user=$9,imap_pass_enc=COALESCE($10,imap_pass_enc),
      smtp_pass_enc=COALESCE($11,smtp_pass_enc),apps_script_url_enc=COALESCE($12,apps_script_url_enc),apps_script_secret_enc=COALESCE($13,apps_script_secret_enc),
      daily_limit=$14,min_delay_seconds=$15,max_jitter_seconds=$16,updated_at=NOW() WHERE id=$1 RETURNING id,label,sender_email`,
      [senderId,body.label.trim(),body.senderName.trim(),body.senderEmail.trim().toLowerCase(),replyToEmail?String(replyToEmail).trim().toLowerCase():null,
       imapHost,imapPort,body.imapSecure!==false,imapUser,imapPassword?encryptSecret(imapPassword):null,smtpPassword,scriptUrl?encryptSecret(scriptUrl):null,scriptSecret,dailyLimit,minDelay,jitter]);
    if (!result.rowCount) return NextResponse.json({error:'Sender not found'},{status:404});
    return NextResponse.json({sender:result.rows[0]},{headers:{'Cache-Control':'no-store'}});
  } catch { return NextResponse.json({error:'Unable to update sender account'},{status:500}); }
  finally { await pool.end(); }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status });
    const body = await request.json() as Record<string, unknown>;
    const senderId = Number(body.senderId);
    const imapHost = typeof body.imapHost === 'string' ? body.imapHost.trim() : '';
    const imapUser = typeof body.imapUser === 'string' ? body.imapUser.trim() : '';
    const imapPassword = typeof body.imapPassword === 'string' ? body.imapPassword : '';
    const imapPort = Number(body.imapPort ?? 993);
    if (!Number.isSafeInteger(senderId) || senderId < 1) return NextResponse.json({ error: 'Invalid sender ID' }, { status: 400 });
    if (!imapHost || imapHost.length > 255 || !imapUser || imapUser.length > 255 || !imapPassword || !Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) return NextResponse.json({ error: 'IMAP host, username, password and valid port are required' }, { status: 400 });
    const result = await pool.query(`UPDATE campaign_senders SET imap_host=$2,imap_port=$3,imap_secure=$4,imap_user=$5,imap_pass_enc=$6,updated_at=NOW() WHERE id=$1 RETURNING id`, [senderId,imapHost,imapPort,body.imapSecure !== false,imapUser,encryptSecret(imapPassword)]);
    if (!result.rowCount) return NextResponse.json({ error: 'Sender not found' }, { status: 404 });
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to update sender IMAP configuration' }, { status: 500 });
  } finally { await pool.end(); }
}

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status });
    const body = await request.json() as Record<string, unknown>;
    const senderId = Number(body.senderId);
    if (!Number.isSafeInteger(senderId) || senderId < 1) return NextResponse.json({ error: 'Invalid sender ID' }, { status: 400 });
    const imapHost = typeof body.imapHost === 'string' ? body.imapHost.trim() : '';
    const imapUser = typeof body.imapUser === 'string' ? body.imapUser.trim() : '';
    const imapPassword = typeof body.imapPassword === 'string' ? body.imapPassword : '';
    const imapPort = Number(body.imapPort ?? 993);
    const replyToEmail = body.replyToEmail == null || body.replyToEmail === '' ? null : body.replyToEmail;
    if (imapHost.length > 255 || imapUser.length > 255 || !Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) return NextResponse.json({ error: 'Invalid IMAP settings' }, { status: 400 });
    if (!imapHost || !imapUser || !imapPassword) return NextResponse.json({ error: 'IMAP host, username and app password are required' }, { status: 400 });
    if (replyToEmail !== null && !validEmail(replyToEmail)) return NextResponse.json({ error: 'Invalid Reply-To email' }, { status: 400 });
    const result = await pool.query(`UPDATE campaign_senders SET imap_host=$2,imap_port=$3,imap_secure=$4,imap_user=$5,imap_pass_enc=$6,reply_to_email=$7,updated_at=NOW() WHERE id=$1 RETURNING id`,
      [senderId,imapHost,imapPort,body.imapSecure !== false,imapUser,encryptSecret(imapPassword),replyToEmail ? String(replyToEmail).trim().toLowerCase() : null]);
    if (!result.rowCount) return NextResponse.json({ error: 'Sender not found' }, { status: 404 });
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to update sender inbox settings' }, { status: 500 });
  } finally { await pool.end(); }
}
