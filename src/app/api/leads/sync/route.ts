import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { assertListmonkList, upsertListmonkSubscriber } from '../../../../services/listmonk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
    if (!['admin','operator'].includes(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    const body = await request.json() as { listId?: unknown; leadIds?: unknown };
    const listId = Number(body.listId);
    if (!Number.isSafeInteger(listId) || listId < 1 || !Array.isArray(body.leadIds) || body.leadIds.length < 1 || body.leadIds.length > 200) {
      return NextResponse.json({ error: 'Select a Listmonk list and between 1 and 200 leads' }, { status: 400, headers: noStore });
    }
    const leadIds = [...new Set(body.leadIds.map(Number))];
    if (leadIds.some(id => !Number.isSafeInteger(id) || id < 1)) return NextResponse.json({ error: 'Invalid lead selection' }, { status: 400, headers: noStore });
    await assertListmonkList(listId);
    await pool.query(`UPDATE listmonk_syncs SET
      status=CASE WHEN attempts+1 >= max_attempts THEN 'dead_letter' ELSE 'failed' END,
      attempts=attempts+1,
      next_attempt_at=CASE WHEN attempts+1 >= max_attempts THEN NULL
        ELSE NOW()+make_interval(secs => LEAST(3600,15*power(2,LEAST(attempts,8)))::int) END,
      lease_expires_at=NULL,last_error='Recovered expired Listmonk sync lease',updated_at=NOW()
      WHERE status='processing' AND lease_expires_at <= NOW()`);
    const result = { synced: 0, alreadySynced: 0, suppressed: 0, skipped: 0, failed: 0 };
    for (const leadId of leadIds) {
      const idempotencyKey = createHash('sha256').update(`leadpulse:listmonk:${leadId}:${listId}`).digest('hex');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const leadResult = await client.query(
          `SELECT e.id,e.email,e.domain,e.full_name,e.job_title,e.company_name,e.industry,e.location,e.status
             FROM extracted_emails e WHERE e.id=$1 FOR UPDATE`,
          [leadId],
        );
        if (!leadResult.rowCount) { result.skipped++; await client.query('COMMIT'); continue; }
        const lead = leadResult.rows[0];
        const suppressed = await client.query(
          `SELECT 1 FROM suppression_list s WHERE (s.email IS NOT NULL AND lower(s.email)=lower($1)) OR (s.domain IS NOT NULL AND lower(s.domain)=lower($2)) LIMIT 1`,
          [lead.email, lead.domain],
        );
        if (suppressed.rowCount || lead.status === 'suppressed') {
          result.suppressed++;
          await client.query('COMMIT');
          continue;
        }
        if (!['valid','enriched'].includes(lead.status)) { result.skipped++; await client.query('COMMIT'); continue; }
        await client.query(
          `INSERT INTO listmonk_syncs(lead_id,list_id,idempotency_key,status,lease_expires_at,attempts)
           VALUES($1,$2,$3,'processing',NOW()+INTERVAL '2 minutes',1)
           ON CONFLICT(lead_id,list_id) DO NOTHING`,
          [lead.id, listId, idempotencyKey],
        );
        const sync = await client.query('SELECT id,status,lease_expires_at FROM listmonk_syncs WHERE lead_id=$1 AND list_id=$2 FOR UPDATE', [lead.id, listId]);
        if (sync.rows[0].status === 'synced') { result.alreadySynced++; await client.query('COMMIT'); continue; }
        if (sync.rows[0].status === 'dead_letter') { result.skipped++; await client.query('COMMIT'); continue; }
        const retryReady = await client.query('SELECT next_attempt_at FROM listmonk_syncs WHERE id=$1', [sync.rows[0].id]);
        if (retryReady.rows[0]?.next_attempt_at && new Date(retryReady.rows[0].next_attempt_at).getTime() > Date.now()) {
          result.skipped++; await client.query('COMMIT'); continue;
        }
        if (sync.rows[0].status === 'processing' && sync.rows[0].lease_expires_at && new Date(sync.rows[0].lease_expires_at).getTime() > Date.now() - 120000) {
          // This request owns a newly inserted processing row only when attempts=1 and updated_at is current.
          const fresh = await client.query('SELECT attempts,updated_at FROM listmonk_syncs WHERE id=$1', [sync.rows[0].id]);
          if (Number(fresh.rows[0].attempts) > 1 && Date.now() - new Date(fresh.rows[0].updated_at).getTime() < 120000) {
            result.skipped++; await client.query('COMMIT'); continue;
          }
        }
        await client.query(
          `UPDATE listmonk_syncs SET status='processing',lease_expires_at=NOW()+INTERVAL '2 minutes',
            attempts=CASE WHEN status='pending' AND attempts=0 THEN 1 ELSE attempts END,
            next_attempt_at=NULL,last_error=NULL,updated_at=NOW() WHERE id=$1`,
          [sync.rows[0].id],
        );
        const subscriberId = await upsertListmonkSubscriber({
          email: lead.email, name: lead.full_name || lead.company_name || lead.email, listId,
          attribs: { domain: lead.domain, company: lead.company_name, job_title: lead.job_title, industry: lead.industry, location: lead.location, source: 'LeadPulse' },
        });
        await client.query(
          `UPDATE listmonk_syncs SET status='synced',listmonk_subscriber_id=$2,lease_expires_at=NULL,
            next_attempt_at=NULL,synced_at=NOW(),last_error=NULL,updated_at=NOW() WHERE id=$1`,
          [sync.rows[0].id, subscriberId],
        );
        await client.query('COMMIT');
        result.synced++;
      } catch {
        await client.query('ROLLBACK').catch(() => undefined);
        result.failed++;
        await pool.query(
          `INSERT INTO listmonk_syncs(lead_id,list_id,idempotency_key,status,attempts,last_error,next_attempt_at)
           VALUES($1,$2,$3,'failed',1,'Listmonk sync failed',NOW()+INTERVAL '15 seconds')
           ON CONFLICT(lead_id,list_id) DO UPDATE SET
             status=CASE WHEN listmonk_syncs.status IN ('synced','dead_letter') THEN listmonk_syncs.status
               WHEN listmonk_syncs.attempts+1 >= listmonk_syncs.max_attempts THEN 'dead_letter' ELSE 'failed' END,
             attempts=CASE WHEN listmonk_syncs.status IN ('synced','dead_letter') THEN listmonk_syncs.attempts ELSE listmonk_syncs.attempts+1 END,
             next_attempt_at=CASE WHEN listmonk_syncs.status IN ('synced','dead_letter') OR listmonk_syncs.attempts+1 >= listmonk_syncs.max_attempts THEN NULL
               ELSE NOW()+make_interval(secs => LEAST(3600,15*power(2,LEAST(listmonk_syncs.attempts,8)))::int) END,
             lease_expires_at=NULL,last_error=CASE WHEN listmonk_syncs.status='synced' THEN NULL ELSE 'Listmonk sync failed' END,updated_at=NOW()`,
          [leadId, listId, idempotencyKey],
        ).catch(() => undefined);
      } finally { client.release(); }
    }
    return NextResponse.json(result, { headers: noStore });
  } catch {
    return NextResponse.json({ error: 'Listmonk sync could not be completed' }, { status: 503, headers: noStore });
  } finally { await pool.end(); }
}
