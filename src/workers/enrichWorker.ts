import { randomInt } from 'node:crypto';
import { findBlacklistMatch } from '../services/leadBlacklist.ts';
import { createDatabasePool } from '../db.ts';
import { decryptSecret } from '../security.ts';
import { isFreeWebmail, scrubEmail } from '../emailScrubber.ts';
import type { Pool } from 'pg';
import { reapExpiredLeadLeases } from './leaseRecovery.ts';

type Settings = {
  filter_role_based_emails: boolean; reacher_enabled: boolean; reacher_endpoint_url: string | null;
  enrichment_provider: 'searxng_smolagents' | 'disabled'; smolagents_endpoint_url: string;
  searxng_endpoint_url: string; enrichment_concurrency: number; enrichment_min_delay_seconds: number;
  enrichment_max_jitter_seconds: number; enrichment_daily_request_cap: number;
  enrichment_searxng_engines: string[]; enrichment_retry_limit: number; enrichment_timeout_seconds: number;
  llm_enabled: boolean; llm_base_url: string | null; llm_model_id: string | null; llm_api_key_enc: string | null;
};
type Lead = { id: number; email: string; domain: string; source_url: string; prior_status: 'pending'|'valid'|'catch_all'; smtp_status: string | null };
type Verification = 'valid'|'catch_all';
class EnrichmentCapacityError extends Error {}
type Enrichment = {
  full_name?: string | null; job_title?: string | null; company_name?: string | null;
  industry?: string | null; employee_count?: number | null; location?: string | null; linkedin_url?: string | null;
  queries_used?: number;
};
const pool = createDatabasePool();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function settings(): Promise<Settings> {
  const r = await pool.query('SELECT * FROM system_settings WHERE id=1');
  if (!r.rows[0]) throw new Error('system_settings row 1 is missing');
  return r.rows[0] as Settings;
}

async function reapExpired(client: import('pg').PoolClient): Promise<void> {
  await reapExpiredLeadLeases(client);
}

async function claimBatch(limit: number, leaseSeconds: number, includeVerified: boolean): Promise<Lead[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await reapExpired(client);
    const result = await client.query<Lead>(`WITH picked AS (
      SELECT id,status AS prior_status FROM extracted_emails
      WHERE (status='pending' OR ($3 AND status IN ('valid','catch_all') AND enriched_at IS NULL))
        AND (available_at IS NULL OR available_at <= NOW())
      ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, discovered_at, id
      FOR UPDATE SKIP LOCKED LIMIT $1
    )
    UPDATE extracted_emails e SET status='processing', locked_at=NOW(),
      lease_expires_at=NOW()+make_interval(secs => $2), updated_at=NOW()
    FROM picked WHERE e.id=picked.id
    RETURNING e.id,e.email,e.domain,e.source_url,picked.prior_status,e.smtp_status`, [limit, leaseSeconds, includeVerified]);
    await client.query('COMMIT');
    return result.rows;
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  } finally { client.release(); }
}

async function suppressed(email: string, domain: string): Promise<boolean> {
  const r = await pool.query('SELECT 1 FROM suppression_list WHERE lower(email)=lower($1) OR lower(domain)=lower($2) LIMIT 1',[email,domain]);
  return (r.rowCount ?? 0) > 0;
}

async function reacherVerify(endpoint: string, email: string, timeout: number): Promise<'valid'|'catch_all'|'invalid'|'unknown'> {
  const response = await fetch(endpoint, { method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({to_email:email,from_email:'postmaster@leadspulse.uk',hello_name:'leadspulse.uk'}), signal:AbortSignal.timeout(timeout*1000), redirect:'error' });
  if (!response.ok) throw new Error(`Reacher HTTP ${response.status}`);
  const data = await response.json() as Record<string, unknown>;
  const result = String(data.is_reachable ?? data.status ?? '').toLowerCase();
  if (result === 'safe' || result === 'valid' || result === 'true') return 'valid';
  if (result === 'risky' || result === 'accept_all' || result === 'catch_all') return 'catch_all';
  // Reacher's negative SMTP verdict is advisory only. Some hosted mail systems accept RCPT TO while suppressing recipient enumeration; never invalidate a lead from this signal alone. Downstream delivery/bounce feedback remains authoritative.
  if (result === 'invalid' || result === 'false' || result === 'unsafe') return 'unknown';
  return 'unknown';
}

async function reserveRequests(count: number, cap: number): Promise<boolean> {
  if (count <= 0 || cap === 0) return true;
  const r = await pool.query(`INSERT INTO enrichment_daily_usage(usage_date,requests_used)
    SELECT CURRENT_DATE,$1 WHERE $2=0 OR $1 <= $2
    ON CONFLICT (usage_date) DO UPDATE
    SET requests_used=enrichment_daily_usage.requests_used+EXCLUDED.requests_used,updated_at=NOW()
    WHERE $2=0 OR enrichment_daily_usage.requests_used+EXCLUDED.requests_used <= $2
    RETURNING requests_used`,[count,cap]);
  return r.rowCount === 1;
}

async function enrich(lead: Lead, config: Settings): Promise<Enrichment | null> {
  if (config.enrichment_provider === 'disabled') return null;
  const cached = isFreeWebmail(lead.domain) ? null : (await pool.query(
    'SELECT full_name,job_title,company_name,industry,employee_count,location,linkedin_url FROM enrichment_company_cache WHERE domain=$1',[lead.domain]
  )).rows[0] ?? null;
  const requestBudget = cached ? 1 : (isFreeWebmail(lead.domain) ? 1 : 2);
  if (!(await reserveRequests(requestBudget, config.enrichment_daily_request_cap))) throw new EnrichmentCapacityError('Daily enrichment request cap reached');
  const token = process.env.SMOLAGENTS_AUTH_TOKEN?.trim();
  if (!token) throw new Error('SMOLAGENTS_AUTH_TOKEN is not configured');
  const llmApiKey = config.llm_api_key_enc ? decryptSecret(config.llm_api_key_enc) : null;
  let lastError: unknown;
  for (let attempt=0; attempt<=config.enrichment_retry_limit; attempt++) {
    try {
      const response = await fetch(config.smolagents_endpoint_url, {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(config.enrichment_timeout_seconds*1000),
        headers:{'content-type':'application/json', authorization:`Bearer ${token}`},
        body:JSON.stringify({
          email:lead.email,domain:lead.domain,source_url:lead.source_url,
          is_free_webmail:isFreeWebmail(lead.domain),cached_company:cached,
          searxng_url:config.searxng_endpoint_url,engines:config.enrichment_searxng_engines,
          retry_limit:config.enrichment_retry_limit,timeout_seconds:config.enrichment_timeout_seconds,
          llm:{enabled:config.llm_enabled,base_url:config.llm_base_url,model_id:config.llm_model_id,api_key:llmApiKey}
        })
      });
      if (!response.ok) throw new Error(`Enrichment sidecar HTTP ${response.status}`);
      return await response.json() as Enrichment;
    } catch (error) {
      lastError=error;
      if (attempt < config.enrichment_retry_limit) await sleep(Math.min(8000,500*2**attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Enrichment sidecar failed');
}

async function enrichAndPersist(lead: Lead, config: Settings, verification: Verification): Promise<void> {
  const free = isFreeWebmail(lead.domain);
  const lock = free ? null : await pool.connect();
  try {
    if (lock) await lock.query('SELECT pg_advisory_lock(hashtext($1))',[`leadpulse:enrich:${lead.domain}`]);
    const result = await enrich(lead,config);
    if (result && !free) await pool.query(`INSERT INTO enrichment_company_cache(domain,full_name,job_title,company_name,industry,employee_count,location,linkedin_url)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(domain) DO UPDATE SET
      full_name=COALESCE(EXCLUDED.full_name,enrichment_company_cache.full_name),
      job_title=COALESCE(EXCLUDED.job_title,enrichment_company_cache.job_title),
      company_name=COALESCE(EXCLUDED.company_name,enrichment_company_cache.company_name),
      industry=COALESCE(EXCLUDED.industry,enrichment_company_cache.industry),
      employee_count=COALESCE(EXCLUDED.employee_count,enrichment_company_cache.employee_count),
      location=COALESCE(EXCLUDED.location,enrichment_company_cache.location),
      linkedin_url=COALESCE(EXCLUDED.linkedin_url,enrichment_company_cache.linkedin_url),enriched_at=NOW()`,
      [lead.domain,result.full_name??null,result.job_title??null,result.company_name??null,result.industry??null,result.employee_count??null,result.location??null,result.linkedin_url??null]);
    if (result) await updateLead(lead,{status:verification === 'catch_all' ? 'catch_all' : 'enriched',mx_valid:true,smtp_status:verification,
      full_name:result.full_name??null,job_title:result.job_title??null,company_name:result.company_name??null,
      industry:result.industry??null,employee_count:result.employee_count??null,location:result.location??null,
      linkedin_url:result.linkedin_url??null,enriched_at:new Date(),error_message:null,available_at:null});
    else await updateLead(lead,{status:verification,mx_valid:true,smtp_status:verification});
  } finally {
    if (lock) {
      await lock.query('SELECT pg_advisory_unlock(hashtext($1))',[`leadpulse:enrich:${lead.domain}`]).catch(()=>undefined);
      lock.release();
    }
  }
}

async function updateLead(lead: Lead, patch: Record<string, unknown>): Promise<void> {
  const { status, ...fields } = patch;
  const keys=Object.keys(fields), values=Object.values(fields);
  const set=keys.map((key,i)=>`${key}=$${i+2}`).join(',');
  await pool.query(`UPDATE extracted_emails SET ${set}${set ? ',' : ''}status=$${values.length+2},
    locked_at=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE id=$1 AND status='processing'`,
    [lead.id,...values,status]);
}

async function deferEnrichment(lead: Lead, verification: Verification, error: unknown): Promise<void> {
  await pool.query(`UPDATE extracted_emails SET
    status=CASE WHEN retry_count+1 >= max_retries THEN 'dead_letter' ELSE $2 END,
    retry_count=retry_count+1,
    available_at=CASE WHEN retry_count+1 >= max_retries THEN NULL
      ELSE NOW()+make_interval(secs => LEAST(3600,15*power(2,LEAST(retry_count,8)))::int) END,
    error_message=$3,locked_at=NULL,lease_expires_at=NULL,updated_at=NOW()
    WHERE id=$1 AND status='processing'`,
    [lead.id,verification,error instanceof Error?error.message.slice(0,500):'Enrichment unavailable']);
}

async function deferUntilTomorrow(lead: Lead, verification: Verification): Promise<void> {
  await pool.query(`UPDATE extracted_emails SET status=$2,
    available_at=date_trunc('day',NOW())+interval '1 day',
    error_message='Daily enrichment request cap reached',
    locked_at=NULL,lease_expires_at=NULL,updated_at=NOW()
    WHERE id=$1 AND status='processing'`,[lead.id,verification]);
}

async function processLead(lead: Lead, config: Settings): Promise<void> {
  try {
    if (await suppressed(lead.email,lead.domain)) {
      await updateLead(lead,{status:'suppressed',error_message:'Suppression list match'});
      return;
    }

    let verification: Verification = lead.prior_status === 'catch_all' ? 'catch_all' : 'valid';
    const blacklist = await findBlacklistMatch(pool, lead.email, lead.domain);
    if (blacklist) {
      await updateLead(lead,{status:'junk',error_message:`Admin blacklist ${blacklist.kind}: ${blacklist.pattern} — ${blacklist.reason}`,mx_valid:false});
      return;
    }
    if (lead.prior_status === 'pending') {
      const scrub=await scrubEmail(lead.email,config.filter_role_based_emails);
      if (scrub.status==='junk'||scrub.status==='invalid') {
        await updateLead(lead,{status:scrub.status,error_message:scrub.reason,mx_valid:false});
        return;
      }
      // Persist the canonical address/domain before any downstream verification or enrichment.
      lead.email=scrub.email;
      lead.domain=scrub.domain;
      await pool.query(`UPDATE extracted_emails SET email=$2,domain=$3,updated_at=NOW()
        WHERE id=$1 AND status='processing'`,[lead.id,lead.email,lead.domain]);
      if (config.reacher_enabled && config.reacher_endpoint_url) {
        try {
          const result=await reacherVerify(config.reacher_endpoint_url,scrub.email,config.enrichment_timeout_seconds);
          if (result==='invalid') {
            await updateLead(lead,{status:'invalid',error_message:'Reacher rejected mailbox',mx_valid:true,smtp_status:result});
            return;
          }
          if (result==='catch_all') verification='catch_all';
        } catch { /* SMTP verification is explicitly best-effort on VPS networks. */ }
      }
    }

    if (config.enrichment_provider === 'disabled') {
      await updateLead(lead,{status:verification,mx_valid:true,smtp_status:verification});
      return;
    }
    try {
      await enrichAndPersist(lead,config,verification);
    } catch (error) {
      if (error instanceof EnrichmentCapacityError) await deferUntilTomorrow(lead,verification);
      else await deferEnrichment(lead,verification,error);
    }
  } catch (error) {
    await pool.query(`UPDATE extracted_emails SET
      status=CASE WHEN retry_count+1 >= max_retries THEN 'dead_letter' ELSE 'pending' END,
      retry_count=retry_count+1,
      available_at=CASE WHEN retry_count+1 >= max_retries THEN NULL
        ELSE NOW()+make_interval(secs => LEAST(3600,15*power(2,LEAST(retry_count,8)))::int) END,
      error_message=$2,locked_at=NULL,lease_expires_at=NULL,updated_at=NOW()
      WHERE id=$1 AND status='processing'`,[lead.id,error instanceof Error?error.message.slice(0,500):'Gate 4 processing failed']);
  }
}

let stopping=false;
process.on('SIGINT',()=>{stopping=true;});
process.on('SIGTERM',()=>{stopping=true;});

async function main():Promise<void> {
  const once=process.argv.includes('--once');
  while(!stopping) {
    const config=await settings();
    const batch=await claimBatch(Math.max(1,config.enrichment_concurrency),Math.max(300,config.enrichment_timeout_seconds*(config.enrichment_retry_limit+1)+60),config.enrichment_provider !== 'disabled');
    if (!batch.length) {
      if (once) break;
      await sleep(3000); continue;
    }
    let next=0;
    const workers=Array.from({length:Math.min(batch.length,config.enrichment_concurrency)},async()=>{
      while(next<batch.length&&!stopping) {
        const lead=batch[next++];
        await processLead(lead,config);
        const delay=(Number(config.enrichment_min_delay_seconds)+Math.random()*Number(config.enrichment_max_jitter_seconds))*1000;
        if(delay>0) await sleep(delay);
      }
    });
    await Promise.all(workers);
    if(once) break;
  }
}
main().catch(error=>{ console.error('Gate 4 worker stopped:',error instanceof Error?error.message:'unknown error');process.exitCode=1; })
.finally(async()=>{await pool.end();});
