import type { Pool } from 'pg';
import { decryptSecret } from '../security.ts';
import { resolveSourceDestination } from '../sourceDestination.ts';
import { sourceTlsOptions } from '../sourceTlsOptions.ts';
import { claimDiscoveryRecords, reapExpiredDiscoveryLeases } from '../sourceIndexer.ts';

const MAX_RECORD_RETRIES = 5;

export type DiscoveryRecord = {
  id: string;
  email?: string | null;
  website?: string | null;
  company?: string | null;
  firstname?: string | null;
  lastname?: string | null;
  title?: string | null;
  industry?: string | null;
  city?: string | null;
  company_city?: string | null;
  country?: string | null;
};

export type SearchResult = { organic?: Array<{ link?: string }> };
export type SearchFn = (query: string, options: Record<string, unknown>, apiKey: string) => Promise<SearchResult>;

export function normalizeRootOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (!url.hostname || url.hostname === 'localhost' || !url.hostname.includes('.')) return null;
    url.hash = '';
    url.search = '';
    url.pathname = '/';
    return url.origin;
  } catch { return null; }
}

export function renderQueryTemplate(template: string, record: DiscoveryRecord): { query: string; droppedClauses: string[] } {
  const values: Record<string, string> = {};
  for (const key of ['company','firstname','lastname','title','industry','city','company_city','country','website'] as const) {
    values[key] = String(record[key] ?? '').trim();
  }
  const droppedClauses: string[] = [];
  let query = template.replace(/\{\{([a-z_]+)\}\}/gi, (_match, raw: string) => {
    const key = raw.toLowerCase();
    if (!(key in values)) throw new Error(`Unsupported query token: ${key}`);
    return values[key] ? values[key].replace(/[\r\n"]/g, ' ').trim() : '';
  });
  query = query.replace(/\s+/g, ' ').trim();
  // Remove empty quoted terms and dangling boolean operators left by empty tokens.
  query = query.replace(/""/g, '').replace(/\b(AND|OR)\b\s*(?=\)|$)/gi, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
  for (const [key, value] of Object.entries(values)) if (!value && template.includes(`{{${key}}}`)) droppedClauses.push(key);
  return { query, droppedClauses };
}

export function matchesRuleConditions(conditions: unknown, record: DiscoveryRecord): boolean {
  if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions)) return false;
  for (const [key, expected] of Object.entries(conditions as Record<string, unknown>)) {
    if (!['company','firstname','lastname','title','industry','city','company_city','country','website','email'].includes(key)) return false;
    const actual = String((record as Record<string, unknown>)[key] ?? '').trim().toLowerCase();
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      const condition = expected as Record<string, unknown>;
      if (condition.exists === true && !actual) return false;
      if (condition.exists === false && actual) return false;
      if (typeof condition.equals === 'string' && actual !== condition.equals.toLowerCase()) return false;
      if (Array.isArray(condition.in) && !condition.in.some(v => typeof v === 'string' && v.toLowerCase() === actual)) return false;
    } else if (typeof expected === 'string' && actual !== expected.toLowerCase()) return false;
  }
  return true;
}

function emailDomain(email?: string | null): string | null {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return null;
  return email.trim().split('@').pop()!.toLowerCase();
}

function websiteDomain(website?: string | null): string | null {
  const origin = website ? normalizeRootOrigin(website) : null;
  return origin ? new URL(origin).hostname.toLowerCase() : null;
}

export async function isSuppressed(pool: Pool, email?: string | null, domain?: string | null): Promise<boolean> {
  const normalizedEmail = email?.trim().toLowerCase() || null;
  const normalizedDomain = domain?.trim().toLowerCase().replace(/^www\./, '') || null;
  if (!normalizedEmail && !normalizedDomain) return false;
  const result = await pool.query(
    `SELECT 1 FROM suppression_list
      WHERE ($1::text IS NOT NULL AND lower(email) = $1)
         OR ($2::text IS NOT NULL AND lower(regexp_replace(domain, '^www[.]', '')) = $2)
      LIMIT 1`,
    [normalizedEmail, normalizedDomain],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function insertSeed(pool: Pool, url: string, options: {
  sourceClientId?: string | null; campaignId?: number | null; discoverySource: 'record_queue'|'keyword_fallback'|'bulk_fallback';
  keyword?: string | null; hopDepth?: number; discoveredFrom?: string | null;
}): Promise<number> {
  const parsed = new URL(url);
  if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Only credential-free HTTP(S) seed URLs are allowed');
  const result = await pool.query(
    `INSERT INTO seed_urls (url, domain, source_client_id, campaign_id, discovery_source, keyword, hop_depth, discovered_from)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (url, hop_depth) DO NOTHING RETURNING id`,
    [parsed.toString(), parsed.hostname.toLowerCase(), options.sourceClientId ?? null, options.campaignId ?? null,
      options.discoverySource, options.keyword ?? null, options.hopDepth ?? 0, options.discoveredFrom ?? null],
  );
  return result.rowCount ?? 0;
}

export async function insertUrlAndRoot(pool: Pool, value: string, options: Parameters<typeof insertSeed>[2]): Promise<number> {
  const parsed = new URL(value);
  const root = normalizeRootOrigin(value);
  if (!root) throw new Error('Invalid public website URL');
  const exact = await insertSeed(pool, parsed.toString(), options);
  const rootAdded = parsed.pathname !== '/' || parsed.search !== '' ? await insertSeed(pool, root, options) : 0;
  return exact + rootAdded;
}

export async function addBulkSeeds(pool: Pool, urls: string[]): Promise<{ inserted: number; suppressed: number; rejected: number }> {
  let inserted = 0, suppressed = 0, rejected = 0;
  for (const raw of urls) {
    try {
      const root = normalizeRootOrigin(raw);
      if (!root) { rejected++; continue; }
      const domain = new URL(root).hostname;
      if (await isSuppressed(pool, null, domain)) { suppressed++; continue; }
      inserted += await insertUrlAndRoot(pool, raw, { discoverySource: 'bulk_fallback', hopDepth: 0 });
    } catch { rejected++; }
  }
  return { inserted, suppressed, rejected };
}

export const serperSearch: SearchFn = async (query, options, apiKey) => {
  const response = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: query, ...options }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 429) throw Object.assign(new Error('Serper quota/rate limit reached'), { status: 429 });
  if (!response.ok) throw new Error(`Serper request failed with HTTP ${response.status}`);
  return await response.json() as SearchResult;
};

async function reserveSerperBudget(pool: Pool, ruleId?: number): Promise<{ apiKey: string; cost: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT serper_api_key_enc, serper_daily_request_cap, serper_daily_spend_cap,
              serper_cost_per_request_usd, serper_paused, serper_usage_date,
              serper_requests_today, serper_spend_today
         FROM system_settings WHERE id=1 FOR UPDATE`,
    );
    if (locked.rowCount !== 1) throw new Error('Discovery settings are not initialized');
    const s = locked.rows[0];
    if (s.serper_paused) throw new Error('Serper is paused by administrator or quota control');
    const cost = Number(s.serper_cost_per_request_usd);
    const requestCap = Number(s.serper_daily_request_cap);
    const spendCap = Number(s.serper_daily_spend_cap);
    if (!s.serper_api_key_enc || !Number.isFinite(cost) || cost <= 0 || requestCap <= 0 || spendCap <= 0) {
      throw new Error('Serper is fail-closed: configure API key, positive request/spend caps and cost per request');
    }
    const today = new Date().toISOString().slice(0,10);
    if (ruleId !== undefined) {
      const ruleResult = await client.query(
        'SELECT daily_request_cap, requests_today, usage_date FROM serper_query_rules WHERE id=$1 AND is_active=TRUE FOR UPDATE',
        [ruleId],
      );
      if (ruleResult.rowCount !== 1) throw new Error('Query rule is no longer active');
      const rule = ruleResult.rows[0];
      const ruleUsed = rule.usage_date && new Date(rule.usage_date).toISOString().slice(0,10) === today ? Number(rule.requests_today) : 0;
      if (ruleUsed + 1 > Number(rule.daily_request_cap)) throw new Error('Query rule daily request cap reached');
      await client.query('UPDATE serper_query_rules SET usage_date=$2, requests_today=$3 WHERE id=$1', [ruleId,today,ruleUsed+1]);
    }
    const sameDay = s.serper_usage_date && new Date(s.serper_usage_date).toISOString().slice(0,10) === today;
    const usedRequests = sameDay ? Number(s.serper_requests_today) : 0;
    const usedSpend = sameDay ? Number(s.serper_spend_today) : 0;
    if (usedRequests + 1 > requestCap || usedSpend + cost > spendCap) {
      await client.query(`UPDATE system_settings SET serper_paused=TRUE, serper_pause_reason='Daily request or spend cap reached' WHERE id=1`);
      await client.query('COMMIT');
      throw new Error('Serper automatically paused: daily request or spend cap reached');
    }
    await client.query(
      `UPDATE system_settings SET serper_usage_date=$1, serper_requests_today=$2,
         serper_spend_today=$3, serper_daily_spend_cap=serper_daily_spend_cap
       WHERE id=1`,
      [today, usedRequests + 1, usedSpend + cost],
    );
    await client.query('COMMIT');
    return { apiKey: decryptSecret(s.serper_api_key_enc), cost };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

async function runRuleSearch(pool: Pool, query: string, options: Record<string, unknown>, search: SearchFn, ruleId?: number): Promise<SearchResult> {
  const budget = await reserveSerperBudget(pool, ruleId);
  try { return await search(query, options, budget.apiKey); }
  catch (error) {
    if ((error as {status?:number}).status === 429) {
      await pool.query(`UPDATE system_settings SET serper_paused=TRUE, serper_pause_reason='Serper returned HTTP 429/quota response' WHERE id=1`);
    }
    throw error;
  }
}

export async function processRecordDiscovery(pool: Pool, record: DiscoveryRecord, search: SearchFn = serperSearch): Promise<{
  status: 'suppressed'|'processed'; websiteSeeds: number; searchQueries: number; searchSeeds: number; droppedTokens: string[];
}> {
  if (!/^[1-9][0-9]*$/.test(record.id)) throw new Error('record id must be a positive integer');
  const websiteSuppressed = await isSuppressed(pool, record.email, websiteDomain(record.website));
  const emailDomainSuppressed = await isSuppressed(pool, null, emailDomain(record.email));
  if (websiteSuppressed || emailDomainSuppressed) {
    await pool.query(`UPDATE client_record_claims SET status='suppressed', leased_by=NULL, lease_expires_at=NULL, updated_at=NOW() WHERE client_record_id=$1`, [record.id]);
    return { status:'suppressed', websiteSeeds:0, searchQueries:0, searchSeeds:0, droppedTokens:[] };
  }
  let websiteSeeds = 0;
  const root = record.website ? normalizeRootOrigin(record.website) : null;
  if (root) websiteSeeds += await insertSeed(pool, root, { sourceClientId: record.id, discoverySource:'record_queue', hopDepth:0 });
  const settings = await pool.query(
    'SELECT discovery_enabled, discovery_website_mode, serper_enabled, discovery_dry_run FROM system_settings WHERE id=1',
  );
  if (settings.rowCount !== 1) throw new Error('Discovery settings are not initialized');
  const config = settings.rows[0];
  if (!config.discovery_enabled) throw new Error('Record discovery is disabled by administrator');
  if (config.discovery_dry_run) throw new Error('Discovery is in dry-run mode; use rule preview and disable dry-run before processing');
  let searchQueries = 0, searchSeeds = 0;
  const droppedTokens: string[] = [];
  const skipSerper = Boolean(root) && config.discovery_website_mode === 'skip_serper_if_website_exists';
  if (!skipSerper && config.serper_enabled && !config.discovery_dry_run) {
    const rules = await pool.query(
      `SELECT id, query_template, when_conditions, stop_on_match, max_queries_per_record,
              seed_hop_depth, serper_options, is_active
         FROM serper_query_rules WHERE is_active=TRUE ORDER BY priority ASC, id ASC`,
    );
    for (const rule of rules.rows) {
      if (searchQueries >= Number(rule.max_queries_per_record)) continue;
      if (!matchesRuleConditions(rule.when_conditions, record)) continue;
      const rendered = renderQueryTemplate(rule.query_template, record);
      droppedTokens.push(...rendered.droppedClauses);
      if (!rendered.query) continue;
      const result = await runRuleSearch(pool, rendered.query, rule.serper_options ?? {}, search, Number(rule.id));
      searchQueries++;
      const organic = Array.isArray(result.organic) ? result.organic : [];
      for (const item of organic) {
        if (!item.link) continue;
        const rootOrigin = normalizeRootOrigin(item.link);
        if (!rootOrigin || await isSuppressed(pool, null, new URL(rootOrigin).hostname)) continue;
        searchSeeds += await insertUrlAndRoot(pool, item.link, {
          sourceClientId: record.id, discoverySource:'record_queue', hopDepth:Number(rule.seed_hop_depth) || 0,
          discoveredFrom: rendered.query,
        });
      }
      if (rule.stop_on_match && organic.length) break;
    }
  }
  await pool.query(
    `UPDATE client_record_claims SET status='consumed', consumed_at=NOW(), leased_by=NULL,
       lease_expires_at=NULL, queries_executed=$2, seeds_enqueued=$3, updated_at=NOW()
     WHERE client_record_id=$1`,
    [record.id, searchQueries, websiteSeeds + searchSeeds],
  );
  return { status:'processed', websiteSeeds, searchQueries, searchSeeds, droppedTokens };
}

export async function createKeywordCampaign(pool: Pool, input: { keyword: string; countryCode?: string; scheduleType?: 'once'|'daily' }): Promise<number> {
  const keyword = input.keyword.trim();
  const country = (input.countryCode ?? 'za').trim().toLowerCase();
  const schedule = input.scheduleType ?? 'once';
  if (!keyword || keyword.length > 255) throw new Error('keyword is required and must be <=255 characters');
  if (!/^[a-z]{2}$/.test(country)) throw new Error('countryCode must be a two-letter lowercase code');
  if (!['once','daily'].includes(schedule)) throw new Error('scheduleType must be once or daily');
  const result = await pool.query(
    `INSERT INTO keyword_campaigns (keyword,country_code,schedule_type)
     VALUES ($1,$2,$3) RETURNING id`, [keyword,country,schedule],
  );
  return Number(result.rows[0].id);
}

export async function runKeywordCampaign(pool: Pool, campaignId: number, search: SearchFn = serperSearch): Promise<{ queries: number; inserted: number }> {
  const campaign = await pool.query('SELECT id, keyword, country_code, is_active FROM keyword_campaigns WHERE id=$1', [campaignId]);
  if (campaign.rowCount !== 1 || !campaign.rows[0].is_active) throw new Error('Active keyword campaign not found');
  const config = await pool.query('SELECT discovery_enabled, serper_enabled, discovery_dry_run FROM system_settings WHERE id=1');
  if (!config.rows[0]?.discovery_enabled || !config.rows[0]?.serper_enabled || config.rows[0]?.discovery_dry_run) throw new Error('Serper execution is disabled or discovery is in dry-run mode');
  const result = await runRuleSearch(pool, campaign.rows[0].keyword, { gl: campaign.rows[0].country_code }, search);
  let inserted = 0;
  for (const item of result.organic ?? []) {
    if (!item.link) continue;
    const root = normalizeRootOrigin(item.link);
    if (!root || await isSuppressed(pool, null, new URL(root).hostname)) continue;
    inserted += await insertUrlAndRoot(pool, item.link, { discoverySource:'keyword_fallback', campaignId, keyword:campaign.rows[0].keyword, hopDepth:0 });
  }
  await pool.query('UPDATE keyword_campaigns SET last_run_at=NOW(), urls_discovered=urls_discovered+$2 WHERE id=$1', [campaignId,inserted]);
  return { queries:1, inserted };
}


const SOURCE_TOKENS = ['id','email','website','company','firstname','lastname','title','industry','city','company_city','country'] as const;
type SourceEngine = 'mysql'|'postgres';

function quoteSourceIdentifier(value:string, engine:SourceEngine):string {
  if(!/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(value)) throw new Error('Source field mapping contains an invalid identifier');
  return engine==='mysql' ? '`'+value+'`' : '"'+value+'"';
}

/** Read one mapped source row using a pinned destination and read-only transaction. */
export async function fetchSourceRecordById(pool:Pool,id:string):Promise<DiscoveryRecord|null> {
  if(!/^[1-9][0-9]*$/.test(id)) throw new Error('Source record id must be a positive integer');
  const r=await pool.query(
    `SELECT source_db_engine,source_db_host,source_db_port,source_db_name,source_db_schema,
      source_db_table,source_db_user,source_db_pass_enc,source_db_ssl,source_field_mapping
      FROM system_settings WHERE id=1`,
  );
  if(!r.rowCount) throw new Error('Source connector settings are not initialized');
  const c=r.rows[0] as Record<string,unknown>;
  if(c.source_db_engine!=='mysql'&&c.source_db_engine!=='postgres') throw new Error('Unsupported source engine');
  const engine=c.source_db_engine as SourceEngine;
  if(typeof c.source_db_host!=='string'||typeof c.source_db_name!=='string'||typeof c.source_db_user!=='string'||typeof c.source_db_pass_enc!=='string') {
    throw new Error('Configure and test the source connector before record processing');
  }
  const mapping=(typeof c.source_field_mapping==='string'?JSON.parse(c.source_field_mapping):c.source_field_mapping) as Record<string,unknown>;
  if(!mapping||typeof mapping!=='object'||typeof mapping.id!=='string') throw new Error('Map the source primary-key column to id before record processing');
  const selected=SOURCE_TOKENS.filter(token=>typeof mapping[token]==='string'&&/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(mapping[token] as string));
  if(!selected.includes('id')) throw new Error('Source ID mapping is required');
  const destination=await resolveSourceDestination(c.source_db_host);
  const tableName=String(c.source_db_table);
  const table=engine==='mysql'
    ? quoteSourceIdentifier(tableName,engine)
    : [typeof c.source_db_schema==='string'&&c.source_db_schema?c.source_db_schema:'public',tableName].map(v=>quoteSourceIdentifier(v,engine)).join('.');
  const columns=selected.map(token=>`${quoteSourceIdentifier(mapping[token] as string,engine)} AS ${quoteSourceIdentifier(token,engine)}`).join(',');
  const password=decryptSecret(c.source_db_pass_enc);
  let row:Record<string,unknown>|undefined;
  if(engine==='mysql') {
    const mysql=await import('mysql2/promise');
    const connection=await mysql.createConnection({
      host:destination.address,port:Number(c.source_db_port),database:String(c.source_db_name),
      user:String(c.source_db_user),password,ssl:sourceTlsOptions(destination,c.source_db_ssl===true)||undefined,
      connectTimeout:5000,multipleStatements:false,
    });
    try {
      await connection.query('START TRANSACTION READ ONLY');
      const [rows]=await connection.execute(
        `SELECT ${columns} FROM ${table} WHERE ${quoteSourceIdentifier(mapping.id as string,engine)}=? LIMIT 1`,[id],
      );
      row=(rows as unknown as Record<string,unknown>[])[0];
      await connection.rollback();
    } catch(error) { await connection.rollback().catch(()=>undefined); throw error; }
    finally { await connection.end(); }
  } else {
    const {Client}=await import('pg');
    const client=new Client({
      host:destination.address,port:Number(c.source_db_port),database:String(c.source_db_name),
      user:String(c.source_db_user),password,ssl:sourceTlsOptions(destination,c.source_db_ssl===true),
      connectionTimeoutMillis:5000,statement_timeout:10000,
    });
    await client.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const result=await client.query(
        `SELECT ${columns} FROM ${table} WHERE ${quoteSourceIdentifier(mapping.id as string,engine)}=$1 LIMIT 1`,[id],
      );
      row=result.rows[0];
      await client.query('ROLLBACK');
    } catch(error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
    finally { await client.end(); }
  }
  if(!row) return null;
  const record:Record<string,unknown>={};
  for(const token of selected) record[token]=row[token]??null;
  return {id:String(record.id),email:record.email as string|null,website:record.website as string|null,
    company:record.company as string|null,firstname:record.firstname as string|null,lastname:record.lastname as string|null,
    title:record.title as string|null,industry:record.industry as string|null,city:record.city as string|null,
    company_city:record.company_city as string|null,country:record.country as string|null};
}

/** Bounded worker entry point; no source mutation and no activation unless called by an authorized worker. */
export async function processClaimedDiscoveryBatch(pool:Pool,workerId:string,limit=25):Promise<{
  claimed:number;processed:number;suppressed:number;failed:number;expiredReaped:number;
}> {
  const state=await pool.query('SELECT discovery_enabled,discovery_dry_run FROM system_settings WHERE id=1');
  if(!state.rows[0]?.discovery_enabled) throw new Error('Record discovery is disabled by administrator');
  if(state.rows[0]?.discovery_dry_run) throw new Error('Discovery is in dry-run mode; batch processing is disabled');
  const expiredReaped=await reapExpiredDiscoveryLeases(pool,Math.max(100,limit));
  const claims=await claimDiscoveryRecords(pool,workerId,limit,300);
  let processed=0,suppressed=0,failed=0;
  for(const claim of claims) {
    try {
      const record=await fetchSourceRecordById(pool,claim.clientRecordId);
      if(!record) throw new Error('Source record no longer exists');
      const result=await processRecordDiscovery(pool,record);
      if(result.status==='suppressed') suppressed++; else processed++;
    } catch(error) {
      failed++;
      await pool.query(
        `UPDATE client_record_claims SET status=CASE WHEN retry_count+1 >= ${MAX_RECORD_RETRIES} THEN 'failed' ELSE 'unclaimed' END,
          leased_by=NULL,lease_expires_at=NULL,retry_count=retry_count+1,last_error=$2,updated_at=NOW()
         WHERE client_record_id=$1 AND status='leased'`,
        [claim.clientRecordId,error instanceof Error?error.message.slice(0,1000):'Discovery processing failed'],
      );
    }
  }
  return {claimed:claims.length,processed,suppressed,failed,expiredReaped};
}
