import type { Pool } from 'pg';
import { decryptSecret } from '../security.ts';
import mysql from 'mysql2/promise';
import { Client } from 'pg';

export type RecordValues = Record<string, string | null | undefined>;
export type QueryRule = { id: number; name: string; priority: number; query_template: string; when_conditions: Record<string, unknown>; stop_on_match: boolean; max_queries_per_record: number; seed_hop_depth: number; serper_options: Record<string, unknown>; daily_request_cap: number };
export type SerperResult = { organic?: Array<{ link?: string }> };
const TOKENS = ['company','firstname','lastname','title','industry','city','company_city','country','website'] as const;
const SOURCE_FIELDS = [...TOKENS, 'id', 'email'] as const;
const IDENT = /^[A-Za-z_][A-Za-z0-9_$]{0,127}$/;

export function normalizeWebsite(input: unknown): { url: string; domain: string } | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const raw = input.trim();
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')) return null;
    url.hash = ''; url.search = ''; url.pathname = '/';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return { url: `${url.protocol}//${host}/`, domain: host };
  } catch { return null; }
}

export function exactUrl(input: unknown): { url: string; domain: string } | null {
  if (typeof input !== 'string') return null;
  try {
    const url = new URL(input.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')) return null;
    if (/^(localhost|.*\.localhost|.*\.local)$/i.test(url.hostname)) return null;
    url.hash = '';
    return { url: url.toString(), domain: url.hostname.toLowerCase().replace(/^www\./, '') };
  } catch { return null; }
}

export function renderQueryTemplate(template: string, record: RecordValues): string {
  const rendered = template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_match, token: string) => {
    const value = record[token.toLowerCase()];
    return typeof value === 'string' ? value.trim() : '';
  });
  return rendered.replace(/\"\s*\"/g, '').replace(/'\s*'/g, '').replace(/\s+/g, ' ').replace(/\(\s*\)/g, '').replace(/\s+([,;])/g, '$1').replace(/^[,;]+|[,;]+$/g, '').trim();
}

export function ruleMatches(rule: QueryRule, record: RecordValues): boolean {
  const conditions = rule.when_conditions ?? {};
  for (const [field, expected] of Object.entries(conditions)) {
    if (field === 'all' && Array.isArray(expected)) {
      if (!expected.every(item => item && typeof item === 'object' && ruleMatches({ ...rule, when_conditions: item as Record<string, unknown> }, record))) return false;
    } else if (field === 'any' && Array.isArray(expected)) {
      if (!expected.some(item => item && typeof item === 'object' && ruleMatches({ ...rule, when_conditions: item as Record<string, unknown> }, record))) return false;
    } else if (typeof expected === 'object' && expected !== null) {
      const constraint = expected as Record<string, unknown>;
      const actual = String(record[field] ?? '').trim();
      if (constraint.exists === true && !actual) return false;
      if (constraint.exists === false && actual) return false;
      if (typeof constraint.equals === 'string' && actual.toLowerCase() !== constraint.equals.toLowerCase()) return false;
      if (typeof constraint.contains === 'string' && !actual.toLowerCase().includes(constraint.contains.toLowerCase())) return false;
    } else if (typeof expected === 'string' && String(record[field] ?? '').toLowerCase() !== expected.toLowerCase()) return false;
  }
  return true;
}

function domainAllowed(url: string, raw: Record<string, unknown> = {}): boolean {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  const list = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]).filter(x => /^[a-z0-9.-]+$/.test(x)) : [];
  const allow = list(raw.allow_domains ?? raw.domain_allowlist);
  const block = list(raw.block_domains ?? raw.domain_blocklist);
  if (block.some(d => host === d || host.endsWith(`.${d}`))) return false;
  return !allow.length || allow.some(d => host === d || host.endsWith(`.${d}`));
}

function optionsForSerper(raw: Record<string, unknown> = {}): Record<string, string | number> {
  const result: Record<string, string | number> = {};
  for (const key of ['gl','hl','tbs'] as const) if (typeof raw[key] === 'string' && /^[a-zA-Z0-9:_-]{1,64}$/.test(raw[key] as string)) result[key] = raw[key] as string;
  if (Number.isInteger(raw.num) && Number(raw.num) >= 1 && Number(raw.num) <= 100) result.num = Number(raw.num);
  return result;
}

async function fetchSerper(apiKey: string, query: string, options: Record<string, unknown>): Promise<{ results: string[]; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('https://google.serper.dev/search', {
      method: 'POST', headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, ...optionsForSerper(options) }), signal: controller.signal,
    });
    if (!response.ok) return { results: [], status: response.status };
    const payload = await response.json() as SerperResult;
    const results = Array.isArray(payload.organic) ? payload.organic.map(row => row.link).filter((value): value is string => typeof value === 'string').filter(value => { const url=exactUrl(value); return Boolean(url && domainAllowed(url.url,options)); }) : [];
    return { results, status: response.status };
  } finally { clearTimeout(timer); }
}

async function reserveRequest(pool: Pool, ruleCap: number): Promise<{ key: string; reserved: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selected = await client.query<{ serper_api_key_enc: string; serper_daily_request_cap: number; serper_paused: boolean; serper_enabled: boolean; serper_usage_date: string | null; serper_requests_today: number; serper_cost_per_request: string | number; serper_daily_spend_cap: string | number; serper_spend_today: string | number }>(
      `SELECT serper_api_key_enc, serper_daily_request_cap, serper_paused, serper_enabled, serper_usage_date::text, serper_requests_today, serper_cost_per_request, serper_daily_spend_cap, serper_spend_today FROM system_settings WHERE id=1 FOR UPDATE`);
    if (selected.rowCount !== 1) throw new Error('Serper settings are not initialized');
    const s = selected.rows[0];
    if (!s.serper_enabled || s.serper_paused || !s.serper_api_key_enc) { await client.query('ROLLBACK'); return { key: '', reserved: false }; }
    const today = new Date().toISOString().slice(0,10);
    const usageToday = s.serper_usage_date === today ? Number(s.serper_requests_today) : 0;
    const globalCap = Number(s.serper_daily_request_cap);
    const cap = [globalCap, ruleCap].filter(value => value > 0);
    if (cap.length && usageToday >= Math.min(...cap)) { await client.query('ROLLBACK'); return { key: '', reserved: false }; }
    const cost=Number(s.serper_cost_per_request||0);
    if(!Number.isFinite(cost)||cost<0)throw new Error('Invalid configured Serper request cost');
    const priorSpend=s.serper_usage_date===new Date().toISOString().slice(0,10)?Number(s.serper_spend_today):0;
    const spendCap=Number(s.serper_daily_spend_cap);
    if (spendCap>0 && (cost<=0 || priorSpend+cost>spendCap)) { await client.query('ROLLBACK'); return {key:'',reserved:false}; }
    await client.query(`UPDATE system_settings SET serper_usage_date=CURRENT_DATE, serper_requests_today=$1, serper_spend_today=CASE WHEN serper_usage_date=CURRENT_DATE THEN serper_spend_today + $2::numeric ELSE $2::numeric END, updated_at=NOW() WHERE id=1`, [usageToday + 1, cost]);
    await client.query('COMMIT');
    return { key: decryptSecret(s.serper_api_key_enc), reserved: true };
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
  finally { client.release(); }
}

async function pauseSerper(pool: Pool, reason: string): Promise<void> {
  await pool.query('UPDATE system_settings SET serper_paused=TRUE, serper_pause_reason=$1, serper_enabled=FALSE, updated_at=NOW() WHERE id=1', [reason.slice(0,300)]);
}

async function suppressionMatch(pool: Pool, record: RecordValues): Promise<boolean> {
  const email = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
  const website = normalizeWebsite(record.website);
  const domain = website?.domain ?? '';
  const result = await pool.query(
    `SELECT 1 FROM suppression_list WHERE ($1::text <> '' AND lower(email)=$1) OR ($2::text <> '' AND lower(domain)=$2) LIMIT 1`, [email, domain]);
  return (result.rowCount ?? 0) > 0;
}

async function enqueue(pool: Pool, target: { url: string; domain: string }, values: { source: string; sourceClientId?: string; campaignId?: number; keyword?: string; discoveredFrom?: string; hopDepth?: number }): Promise<boolean> {
  const r = await pool.query(
    `INSERT INTO seed_urls (url,domain,source_client_id,campaign_id,discovery_source,keyword,hop_depth,discovered_from,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending') ON CONFLICT (url,hop_depth) DO NOTHING RETURNING id`,
    [target.url,target.domain,values.sourceClientId ?? null,values.campaignId ?? null,values.source,values.keyword ?? null,values.hopDepth ?? 0,values.discoveredFrom ?? null]);
  return (r.rowCount ?? 0) > 0;
}

export async function runRecordDiscovery(pool: Pool, ids: string[], workerId: string, _leaseSeconds: number): Promise<{ processed: number; suppressed: number; seeds: number; searches: number; paused: boolean }> {
  const settings = await pool.query('SELECT discovery_website_mode, source_db_engine, source_db_host, source_db_port, source_db_name, source_db_schema, source_db_table, source_db_user, source_db_pass_enc, source_db_ssl, source_field_mapping FROM system_settings WHERE id=1');
  if (settings.rowCount !== 1) throw new Error('Source connector settings are not initialized');
  const cfg = settings.rows[0];
  const mapping = typeof cfg.source_field_mapping === 'string' ? JSON.parse(cfg.source_field_mapping) : cfg.source_field_mapping;
  if (!mapping || typeof mapping.id !== 'string' || !IDENT.test(mapping.id)) throw new Error('Map the source primary-key column to id before discovery');
  if (!IDENT.test(cfg.source_db_table) || (cfg.source_db_schema && !IDENT.test(cfg.source_db_schema))) throw new Error('Source table/schema identifiers are invalid');
  const selectedFields = Object.entries(mapping as Record<string,string>).filter(([token,column]) => SOURCE_FIELDS.includes(token as typeof SOURCE_FIELDS[number]) && typeof column === 'string' && IDENT.test(column));
  if (!selectedFields.some(([token]) => token === 'id')) throw new Error('Source id mapping is required');
  const { resolvePublicDatabaseHost } = await import('../sourceNetwork.ts');
  const host = await resolvePublicDatabaseHost(cfg.source_db_host);
  const password = decryptSecret(cfg.source_db_pass_enc);
  const cols = selectedFields.map(([,column]) => cfg.source_db_engine === 'mysql' ? `\`${column}\`` : `"${column}"`);
  const aliases = selectedFields.map(([token]) => ` AS "${token}"`);
  const tbl = cfg.source_db_engine === 'mysql' ? `\`${cfg.source_db_table}\`` : `${cfg.source_db_schema ? `"${cfg.source_db_schema}".` : ''}"${cfg.source_db_table}"`;
  let rows: RecordValues[];
  if (cfg.source_db_engine === 'mysql') {
    const conn = await mysql.createConnection({host:host.address,port:cfg.source_db_port,database:cfg.source_db_name,user:cfg.source_db_user,password,ssl:cfg.source_db_ssl?{rejectUnauthorized:true}:undefined,connectTimeout:5000,multipleStatements:false});
    try { await conn.query('START TRANSACTION READ ONLY'); const [data] = await conn.execute(`SELECT ${cols.map((c,i)=>`${c}${aliases[i]}`).join(',')} FROM ${tbl} WHERE ${cfg.source_db_engine==='mysql'?'`'+mapping.id+'`':'"'+mapping.id+'"'} IN (${ids.map(()=>'?').join(',')})`,ids); rows=data as RecordValues[]; await conn.rollback(); }
    catch(e){await conn.rollback().catch(()=>undefined);throw e;} finally{await conn.end();}
  } else {
    const conn=new Client({host:host.address,port:cfg.source_db_port,database:cfg.source_db_name,user:cfg.source_db_user,password,ssl:cfg.source_db_ssl?{rejectUnauthorized:true,servername:host.servername||undefined}:false,connectionTimeoutMillis:5000}); await conn.connect();
    try { await conn.query('BEGIN READ ONLY'); const params=ids; const idCol=`"${mapping.id}"`; const result=await conn.query(`SELECT ${cols.map((c,i)=>`${c}${aliases[i]}`).join(',')} FROM ${tbl} WHERE ${idCol}=ANY($1::bigint[])`,[params]); rows=result.rows; await conn.query('ROLLBACK'); }
    catch(e){await conn.query('ROLLBACK').catch(()=>undefined);throw e;} finally{await conn.end();}
  }
  const rulesResult = await pool.query<QueryRule>('SELECT id,name,priority,query_template,when_conditions,stop_on_match,max_queries_per_record,seed_hop_depth,serper_options,daily_request_cap FROM serper_query_rules WHERE is_active=TRUE ORDER BY priority,id');
  let seeds=0, searches=0, suppressed=0, processed=0, paused=false;
  for (const record of rows) {
    const id=String(record.id ?? '');
    if (!id) continue;
    if (await suppressionMatch(pool,record)) { await pool.query("UPDATE client_record_claims SET status='suppressed',leased_by=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE client_record_id=$1 AND status='leased' AND leased_by=$2",[id,workerId]); suppressed++; continue; }
    const website=normalizeWebsite(record.website);
    let recordSeeds=0;
    if (website && await enqueue(pool,website,{source:'record_queue',sourceClientId:id,hopDepth:0})) { seeds++; recordSeeds++; }
    const skipSerper=Boolean(website) && cfg.discovery_website_mode !== 'run_both';
    let recordSearches=0;
    if (!skipSerper) for (const rule of rulesResult.rows) {
      if (!ruleMatches(rule,record) || recordSearches >= Number(rule.max_queries_per_record)) continue;
      const query=renderQueryTemplate(rule.query_template,record);
      if (!query || query.length > 512) continue;
      const reservation=await reserveRequest(pool,Number(rule.daily_request_cap));
      if (!reservation.reserved) { await pool.query("UPDATE client_record_claims SET status='unclaimed',leased_by=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE client_record_id=$1 AND status='leased' AND leased_by=$2",[id,workerId]); paused=true; break; }
      searches++; recordSearches++;
      let response: {results:string[];status:number};
      try { response=await fetchSerper(reservation.key,query,rule.serper_options ?? {}); }
      catch (e) { await pool.query("UPDATE client_record_claims SET status='unclaimed',leased_by=NULL,lease_expires_at=NULL,last_error=$3,updated_at=NOW() WHERE client_record_id=$1 AND status='leased' AND leased_by=$2",[id,workerId,e instanceof Error?e.message.slice(0,300):'Serper request failed']); throw e; }
      if (response.status===429 || response.status===402 || response.status===403) { await pauseSerper(pool,`Serper provider returned HTTP ${response.status}`); paused=true; break; }
      if(response.status<200||response.status>=300){await pool.query("UPDATE client_record_claims SET status='unclaimed',leased_by=NULL,lease_expires_at=NULL,last_error=$3,updated_at=NOW() WHERE client_record_id=$1 AND status='leased' AND leased_by=$2",[id,workerId,`Serper HTTP ${response.status}`]);throw new Error(`Serper request failed with HTTP ${response.status}`);}
      for (const link of response.results) {
        const exact=exactUrl(link); if (!exact) continue;
        if (await enqueue(pool,exact,{source:'record_queue',sourceClientId:id,discoveredFrom:query,hopDepth:Number(rule.seed_hop_depth)})) { seeds++; recordSeeds++; }
        const root=normalizeWebsite(exact.url);
        if (root && await enqueue(pool,root,{source:'record_queue',sourceClientId:id,discoveredFrom:query,hopDepth:Number(rule.seed_hop_depth)})) { seeds++; recordSeeds++; }
      }
      if (rule.stop_on_match && response.results.length) break;
    }
    await pool.query("UPDATE client_record_claims SET status='consumed',leased_by=NULL,lease_expires_at=NULL,consumed_at=NOW(),queries_executed=queries_executed+$3,seeds_enqueued=seeds_enqueued+$4,updated_at=NOW() WHERE client_record_id=$1 AND status='leased' AND leased_by=$2",[id,workerId,recordSearches,recordSeeds]);
    processed++;
    if (paused) break;
  }
  if(paused) await pool.query("UPDATE client_record_claims SET status='unclaimed',leased_by=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE status='leased' AND leased_by=$1",[workerId]);
  return {processed,suppressed,seeds,searches,paused};
}

export async function runKeywordCampaign(pool: Pool, campaignId: number): Promise<{ requests:number; seeds:number; paused:boolean }> {
  const r=await pool.query('SELECT id,keyword,country_code FROM keyword_campaigns WHERE id=$1 AND is_active=TRUE',[campaignId]);
  if (!r.rowCount) throw new Error('Active keyword campaign not found');
  const campaign=r.rows[0];
  const reservation=await reserveRequest(pool,0);
  if (!reservation.reserved) return {requests:0,seeds:0,paused:true};
  const result=await fetchSerper(reservation.key,String(campaign.keyword),{gl:String(campaign.country_code||'za')});
  if ([429,402,403].includes(result.status)) { await pauseSerper(pool,`Serper provider returned HTTP ${result.status}`); return {requests:1,seeds:0,paused:true}; }
  if(result.status<200||result.status>=300)throw new Error(`Serper request failed with HTTP ${result.status}`);
  let seeds=0;
  for (const link of result.results) { const exact=exactUrl(link); if (!exact) continue; if (await enqueue(pool,exact,{source:'keyword_fallback',campaignId:Number(campaign.id),keyword:String(campaign.keyword)})) seeds++; const root=normalizeWebsite(exact.url); if(root && await enqueue(pool,root,{source:'keyword_fallback',campaignId:Number(campaign.id),keyword:String(campaign.keyword)})) seeds++; }
  await pool.query('UPDATE keyword_campaigns SET last_run_at=NOW(),urls_discovered=urls_discovered+$2 WHERE id=$1',[campaignId,seeds]);
  return {requests:1,seeds,paused:false};
}

export async function addBulkSeeds(pool: Pool, urls: unknown): Promise<number> {
  if (!Array.isArray(urls) || urls.length<1 || urls.length>1000) throw new Error('urls must be an array containing 1 to 1000 entries');
  let count=0;
  for(const raw of urls){ const exact=exactUrl(raw); if(!exact) continue; const suppressed=await pool.query('SELECT 1 FROM suppression_list WHERE lower(domain)=$1 LIMIT 1',[exact.domain]); if(suppressed.rowCount) continue; if(await enqueue(pool,exact,{source:'bulk_fallback'}))count++; }
  return count;
}

export async function validateRuleInput(value: unknown): Promise<Omit<QueryRule,'id'> & {name:string;is_active:boolean}> {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Rule must be an object');
  const v=value as Record<string,unknown>;
  const name=typeof v.name==='string'?v.name.trim():''; const query_template=typeof v.query_template==='string'?v.query_template.trim():'';
  if(!name||name.length>150||!query_template||query_template.length>1000)throw new Error('Rule name and query template are required');
  if(!Number.isInteger(v.priority??100)||Number(v.priority??100)<0||Number(v.priority??100)>100000)throw new Error('priority must be an integer from 0 to 100000');
  if(!Number.isInteger(v.max_queries_per_record??3)||Number(v.max_queries_per_record??3)<0||Number(v.max_queries_per_record??3)>20)throw new Error('max_queries_per_record must be from 0 to 20');
  if(!Number.isInteger(v.seed_hop_depth??0)||Number(v.seed_hop_depth??0)<0||Number(v.seed_hop_depth??0)>10)throw new Error('seed_hop_depth must be from 0 to 10');
  const when=v.when_conditions??{};const opts=v.serper_options??{};
  if(!when||typeof when!=='object'||Array.isArray(when)||!opts||typeof opts!=='object'||Array.isArray(opts))throw new Error('when_conditions and serper_options must be objects');
  return {name,priority:Number(v.priority??100),is_active:v.is_active!==false,query_template,when_conditions:when as Record<string,unknown>,stop_on_match:v.stop_on_match!==false,max_queries_per_record:Number(v.max_queries_per_record??3),seed_hop_depth:Number(v.seed_hop_depth??0),serper_options:opts as Record<string,unknown>,daily_request_cap:Number(v.daily_request_cap??500)};
}
