import { createHash } from 'node:crypto';
import { findBlacklistMatch } from '../services/leadBlacklist.ts';
import { createDatabasePool } from '../db.ts';
import { upsertSubscriberToLists, normalizedEmail } from './listmonkSyncCommon.ts';

const DAILY_LIMIT=2500;
const BATCH_SIZE=100;
const POLL_MS=10000;
const OWNER_LOCK=724190032;
const pool=createDatabasePool();
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
type Lead={id:number;email:string;domain:string;full_name:string|null;job_title:string|null;company_name:string|null;industry:string|null;employee_count:string|null;location:string|null;country:string|null};

async function dailyUsed():Promise<number>{
  const r=await pool.query("SELECT records_synced FROM listmonk_sync_daily_usage WHERE source='local' AND usage_date=CURRENT_DATE");
  return Number(r.rows[0]?.records_synced??0);
}

async function nextBatch(limit:number):Promise<Lead[]>{
  const r=await pool.query<Lead>(`SELECT e.id,e.email,e.domain,e.full_name,e.job_title,e.company_name,e.industry,e.employee_count,e.location,
      COALESCE(c.country,k.country_code) AS country
    FROM extracted_emails e
    LEFT JOIN clients c ON c.source_client_id=e.source_client_id
    LEFT JOIN keyword_campaigns k ON k.id=e.campaign_id
    LEFT JOIN listmonk_local_syncs s ON s.lead_id=e.id
    WHERE e.status IN ('valid','enriched')
      AND (s.id IS NULL OR
        (s.status IN ('pending','failed') AND (s.next_attempt_at IS NULL OR s.next_attempt_at<=NOW())) OR
        (s.status='processing' AND s.lease_expires_at<=NOW()))
    ORDER BY e.discovered_at,e.id
    LIMIT $1`,[limit]);
  return r.rows;
}

async function processLead(lead:Lead):Promise<'synced'|'skipped'|'failed'>{
  const email=normalizedEmail(lead.email);
  if(!email){
    const key=createHash('sha256').update('leadpulse:listmonk:local:'+lead.id).digest('hex');
    await pool.query(`INSERT INTO listmonk_local_syncs(lead_id,idempotency_key,status,last_error)
      VALUES($1,$2,'skipped','Invalid email address') ON CONFLICT(lead_id) DO UPDATE SET status='skipped',
      lease_expires_at=NULL,last_error='Invalid email address',updated_at=NOW()`,[lead.id,key]);
    return 'skipped';
  }
  const key=createHash('sha256').update('leadpulse:listmonk:local:'+lead.id).digest('hex');
  const claim=await pool.query(`INSERT INTO listmonk_local_syncs(lead_id,idempotency_key,status)
    VALUES($1,$2,'pending') ON CONFLICT(lead_id) DO NOTHING`,[lead.id,key]);
  const row=await pool.query('SELECT id,status,attempts,max_attempts,next_attempt_at FROM listmonk_local_syncs WHERE lead_id=$1',[lead.id]);
  const sync=row.rows[0];
  if(sync.status==='synced'||sync.status==='suppressed'||sync.status==='skipped'||sync.status==='dead_letter')return 'skipped';
  if(sync.next_attempt_at&&new Date(sync.next_attempt_at).getTime()>Date.now())return 'skipped';
  const attempt=Number(sync.attempts)+1;
  await pool.query(`UPDATE listmonk_local_syncs SET status='processing',attempts=$2,
    lease_expires_at=NOW()+INTERVAL '2 minutes',next_attempt_at=NULL,last_error=NULL,updated_at=NOW()
    WHERE id=$1`,[sync.id,attempt]);
  try{
    const domain=email.split('@')[1];
    const blocked=await pool.query(`SELECT 1 FROM suppression_list
      WHERE (email IS NOT NULL AND lower(email)=lower($1))
         OR (domain IS NOT NULL AND lower(domain)=lower($2)) LIMIT 1`,[email,domain]);
    if(blocked.rowCount){
      await pool.query(`UPDATE listmonk_local_syncs SET status='suppressed',lease_expires_at=NULL,
        last_error='Suppression list match',updated_at=NOW() WHERE id=$1`,[sync.id]);
      await pool.query("UPDATE extracted_emails SET status='suppressed',locked_at=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE id=$1",[lead.id]);
      return 'skipped';
    }
    const blacklist=await findBlacklistMatch(pool,email,domain);
    if(blacklist){
      const reason=`Admin blacklist ${blacklist.kind}: ${blacklist.pattern} — ${blacklist.reason}`;
      await pool.query(`UPDATE listmonk_local_syncs SET status='skipped',lease_expires_at=NULL,last_error=$2,updated_at=NOW() WHERE id=$1`,[sync.id,reason]);
      await pool.query(`UPDATE extracted_emails SET status='junk',error_message=$2,locked_at=NULL,lease_expires_at=NULL,available_at=NULL,updated_at=NOW() WHERE id=$1 AND status<>'suppressed'`,[lead.id,reason]);
      return 'skipped';
    }
    const subscriberId=await upsertSubscriberToLists({
      email,name:lead.full_name?.trim()||lead.company_name?.trim()||email,country:lead.country,
      attribs:{domain,company:lead.company_name,job_title:lead.job_title,industry:lead.industry,
        employee_count:lead.employee_count,location:lead.location,source:'LeadPulse'},
    });
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`UPDATE listmonk_local_syncs SET status='synced',listmonk_subscriber_id=$2,
        lease_expires_at=NULL,next_attempt_at=NULL,synced_at=NOW(),last_error=NULL,updated_at=NOW() WHERE id=$1`,[sync.id,subscriberId]);
      await client.query('UPDATE extracted_emails SET synced_at=NOW(),updated_at=NOW() WHERE id=$1',[lead.id]);
      await client.query(`INSERT INTO listmonk_sync_daily_usage(source,usage_date,records_synced)
        VALUES('local',CURRENT_DATE,1) ON CONFLICT(source,usage_date) DO UPDATE
        SET records_synced=listmonk_sync_daily_usage.records_synced+1,updated_at=NOW()`);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
    finally{client.release();}
    return 'synced';
  }catch(error){
    const dead=attempt>=Number(sync.max_attempts);
    const message=error instanceof Error?error.message.slice(0,500):'Listmonk sync failed';
    await pool.query(`UPDATE listmonk_local_syncs SET status=$2,lease_expires_at=NULL,
      next_attempt_at=CASE WHEN $3 THEN NULL ELSE NOW()+make_interval(secs=>LEAST(3600,15*power(2,LEAST($4,8)))::int) END,
      last_error=$5,updated_at=NOW() WHERE id=$1`,[sync.id,dead?'dead_letter':'failed',dead,attempt-1,message]);
    return 'failed';
  }
}

async function main():Promise<void>{
  const once=process.argv.includes('--once');
  let stopping=false;
  process.on('SIGINT',()=>{stopping=true;});
  process.on('SIGTERM',()=>{stopping=true;});
  while(!stopping){
    const lockClient=await pool.connect();
    let locked=false;
    try{
      const lock=await lockClient.query('SELECT pg_try_advisory_lock($1) AS locked',[OWNER_LOCK]);
      locked=lock.rows[0]?.locked===true;
      if(!locked){if(once)break;await sleep(POLL_MS);continue;}
      const used=await dailyUsed();
      const remaining=Math.max(0,DAILY_LIMIT-used);
      if(remaining>0){
        const batch=await nextBatch(Math.min(BATCH_SIZE,remaining));
        for(const lead of batch){if(stopping)break;await processLead(lead);}
      }
    }finally{
      if(locked)await lockClient.query('SELECT pg_advisory_unlock($1)',[OWNER_LOCK]).catch(()=>undefined);
      lockClient.release();
    }
    if(once)break;
    await sleep(POLL_MS);
  }
}
main().catch(error=>{process.stderr.write('Local Listmonk sync worker stopped: '+(error instanceof Error?error.message:'unknown error')+'\n');process.exitCode=1;})
.finally(async()=>{await pool.end();});
