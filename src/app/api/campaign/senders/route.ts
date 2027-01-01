import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { isSameOriginRequest } from '../../../../csrf';
import { createDatabasePool } from '../../../../db';
import { decryptSecret, encryptSecret } from '../../../../security';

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
    return NextResponse.json({ senders: result.rows.map((row) => ({ ...row, apps_script_url: row.apps_script_url_enc ? decryptSecret(row.apps_script_url_enc) : null, apps_script_url_enc: undefined })) }, { headers: { 'Cache-Control': 'no-store' } });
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
        scriptUrl ? encryptSecret(scriptUrl) : null,scriptSecret ? encryptSecret(scriptSecret) : null,imapHost,imapPort,body.imapSecure !== false,imapUser,imapPassword ? encryptSecret(imapPassword) : null,dailyLimit,minDelay,jitter]);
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
    if (body.action === 'update_sender') {
      const senderId = Number(body.senderId);
      const provider = body.providerType;
      const label = typeof body.label === 'string' ? body.label.trim() : '';
      const senderName = typeof body.senderName === 'string' ? body.senderName.trim() : '';
      const senderEmail = body.senderEmail;
      const replyToEmail = body.replyToEmail == null || body.replyToEmail === '' ? null : body.replyToEmail;
      if (!Number.isSafeInteger(senderId) || senderId < 1 || !['custom_smtp','google_apps_script'].includes(String(provider)) || !label || label.length > 120 || !senderName || senderName.length > 255 || !validEmail(senderEmail) || (replyToEmail !== null && !validEmail(replyToEmail))) return NextResponse.json({error:'Invalid sender details'}, {status:400});
      const dailyLimit=Number(body.dailyLimit), minDelay=Number(body.minDelaySeconds), jitter=Number(body.maxJitterSeconds);
      const smtpHost=typeof body.smtpHost==='string'&&body.smtpHost.trim()?body.smtpHost.trim():null;
      const smtpUser=typeof body.smtpUser==='string'&&body.smtpUser.trim()?body.smtpUser.trim():null;
      const smtpPassword=typeof body.smtpPassword==='string'&&body.smtpPassword?body.smtpPassword:null;
      const scriptUrl=typeof body.appsScriptUrl==='string'&&body.appsScriptUrl.trim()?body.appsScriptUrl.trim():null;
      const scriptSecret=typeof body.appsScriptSecret==='string'&&body.appsScriptSecret?body.appsScriptSecret:null;
      const imapHost=typeof body.imapHost==='string'&&body.imapHost.trim()?body.imapHost.trim():null;
      const imapUser=typeof body.imapUser==='string'&&body.imapUser.trim()?body.imapUser.trim():null;
      const imapPassword=typeof body.imapPassword==='string'&&body.imapPassword?body.imapPassword:null;
      const smtpPort=Number(body.smtpPort), imapPort=Number(body.imapPort);
      if (![dailyLimit,minDelay,jitter].every(Number.isSafeInteger) || dailyLimit<1 || dailyLimit>100000 || minDelay<0 || minDelay>86400 || jitter<0 || jitter>86400 || !Number.isInteger(smtpPort) || smtpPort<1 || smtpPort>65535 || !Number.isInteger(imapPort) || imapPort<1 || imapPort>65535) return NextResponse.json({error:'Invalid sender quota, pacing or port settings'}, {status:400});
      if (provider==='custom_smtp' && (!smtpHost || !smtpUser || (!smtpPassword && body.smtpPasswordConfigured!==true))) return NextResponse.json({error:'SMTP host and username are required; enter a password only when replacing the saved password'}, {status:400});
      if (provider==='google_apps_script' && !scriptUrl && body.appsScriptConfigured!==true) return NextResponse.json({error:'Apps Script Web App URL is required'}, {status:400});
      if ([imapHost,imapUser,imapPassword].some(Boolean) && !(imapHost&&imapUser&&(imapPassword||body.imapPasswordConfigured===true))) return NextResponse.json({error:'IMAP host, username and password must be supplied together'}, {status:400});
      if (scriptUrl) { try { const url=new URL(scriptUrl); if(url.protocol!=='https:'||url.username||url.password) throw new Error(); } catch { return NextResponse.json({error:'Invalid HTTPS Apps Script URL'}, {status:400}); } }
      const result=await pool.query(`UPDATE campaign_senders SET label=$2,sender_name=$3,sender_email=$4,reply_to_email=$5,provider_type=$6,
        smtp_host=$7,smtp_port=$8,smtp_secure=$9,smtp_user=$10,smtp_pass_enc=CASE WHEN $11::text IS NULL THEN smtp_pass_enc ELSE $12 END,
        apps_script_url_enc=CASE WHEN $13::text IS NULL THEN apps_script_url_enc ELSE $16 END,
        apps_script_secret_enc=CASE WHEN $14::text IS NULL THEN apps_script_secret_enc ELSE $15 END,
        imap_host=$17,imap_port=$18,imap_secure=$19,imap_user=$20,
        imap_pass_enc=CASE WHEN $21::text IS NULL THEN imap_pass_enc ELSE $22 END,
        daily_limit=$23,min_delay_seconds=$24,max_jitter_seconds=$25,updated_at=NOW()
        WHERE id=$1 RETURNING id,label,sender_name,sender_email,provider_type,daily_limit,min_delay_seconds,max_jitter_seconds,is_active,health_status`,
        [senderId,label,senderName,senderEmail.trim().toLowerCase(),replyToEmail?String(replyToEmail).trim().toLowerCase():null,provider,smtpHost,smtpPort,body.smtpSecure===true,smtpUser,smtpPassword, smtpPassword?encryptSecret(smtpPassword):null,scriptUrl,scriptSecret,scriptSecret?encryptSecret(scriptSecret):null,scriptUrl?encryptSecret(scriptUrl):null,imapHost,imapPort,body.imapSecure!==false,imapUser,imapPassword,imapPassword?encryptSecret(imapPassword):null,dailyLimit,minDelay,jitter]);
      if(!result.rowCount) return NextResponse.json({error:'Sender not found'}, {status:404});
      return NextResponse.json({sender:result.rows[0]}, {headers:{'Cache-Control':'no-store'}});
    }
    const senderId = Number(body.senderId);
    const host = typeof body.imapHost === 'string' ? body.imapHost.trim() : '';
    const user = typeof body.imapUser === 'string' ? body.imapUser.trim() : '';
    const password = typeof body.imapPassword === 'string' ? body.imapPassword : '';
    const port = Number(body.imapPort ?? 993);
    if (!Number.isSafeInteger(senderId) || senderId < 1 || !host || host.length > 255 || !user || user.length > 255 || !Number.isInteger(port) || port < 1 || port > 65535) return NextResponse.json({ error: 'Valid sender ID, IMAP host, username and port are required' }, { status: 400 });
    const result = await pool.query(`UPDATE campaign_senders SET imap_host=$2,imap_port=$3,imap_secure=$4,imap_user=$5,imap_pass_enc=CASE WHEN $6::text IS NULL OR $6='' THEN imap_pass_enc ELSE $7 END,updated_at=NOW() WHERE id=$1 RETURNING id,label,imap_host,imap_port,imap_secure,imap_user,(imap_pass_enc IS NOT NULL) AS imap_password_configured`, [senderId,host,port,body.imapSecure !== false,user,password || null,password ? encryptSecret(password) : null]);
    if (!result.rowCount) return NextResponse.json({ error: 'Sender not found' }, { status: 404 });
    return NextResponse.json({ sender: result.rows[0] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to update sender inbox settings' }, { status: 500 });
  } finally { await pool.end(); }
}
