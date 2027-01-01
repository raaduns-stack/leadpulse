import pg from 'pg';
import mysql from 'mysql2/promise';
import { decryptSecret } from '../security.ts';
import { getListmonkLists, upsertListmonkSubscriber } from '../services/listmonk.ts';

const { Pool, Client } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
type Source = 'remote_mariadb' | 'local_leadpulse';
type Payload = Record<string, unknown>;
const sleep = (ms:number) => new Promise(resolve => setTimeout(resolve,ms));
const clean = (v:unknown):string|null => typeof v === 'string' && v.trim() ? v.trim() : (typeof v === 'number' ? String(v) : null);
const emailOf = (v:unknown) => clean(v)?.trim().toLowerCase() ?? '';
const titleCase = (v:string) => v.toLowerCase().replace(/(^|[\s-])([a-z])/g,(_,p,c)=>p+c.toUpperCase());
const aliases:Record<string,string> = {
  usa:'United States', 'u.s.':'United States', 'u.s.a.':'United States', 'united states of america':'United States',
  uk:'United Kingdom', 'great britain':'United Kingdom', 'england':'United Kingdom',
  'uae':'United Arab Emirates', 'south korea':'South Korea', 'republic of korea':'South Korea',
  'north korea':'North Korea', 'russia':'Russia', 'viet nam':'Vietnam', 'czech republic':'Czechia',
  'ivory coast':"Côte d'Ivoire", 'cape verde':'Cabo Verde', 'swaziland':'Eswatini',
  'turkey':'Türkiye', 'burma':'Myanmar', 'macedonia':'North Macedonia',
};
function countryName(value:unknown):string|null {
  const raw=clean(value); if(!raw) return null;
  const key=raw.normalize('NFKC').toLowerCase().replace(/[._]/g,'').replace(/\s+/g,' ').trim();
  if(aliases[key]) return aliases[key];
  const codes:Record<string,string> = {za:'South Africa',us:'United States',gb:'United Kingdom',ca:'Canada',au:'Australia',nz:'New Zealand',ie:'Ireland',de:'Germany',fr:'France',es:'Spain',it:'Italy',nl:'Netherlands',be:'Belgium',ch:'Switzerland',at:'Austria',se:'Sweden',no:'Norway',dk:'Denmark',fi:'Finland',pl:'Poland',pt:'Portugal',br:'Brazil',mx:'Mexico',ar:'Argentina',cl:'Chile',co:'Colombia',in:'India',pk:'Pakistan',bd:'Bangladesh',sg:'Singapore',my:'Malaysia',ph:'Philippines',id:'Indonesia',th:'Thailand',jp:'Japan',cn:'China',hk:'Hong Kong',tw:'Taiwan',kr:'South Korea',ae:'United Arab Emirates',sa:'Saudi Arabia',ng:'Nigeria',ke:'Kenya',eg:'Egypt',ma:'Morocco',il:'Israel',tr:'Türkiye',ru:'Russia',ua:'Ukraine'};
  if(codes[key]) return codes[key];
  if(/^[a-z]{2}$/.test(key)) { const region=new Intl.DisplayNames(['en'],{type:'region'}).of(key.toUpperCase()); if(region && region.toUpperCase()!==key.toUpperCase()) return region; }
  return titleCase(raw);
}
function countryFromLocation(value:unknown):string|null {
  const raw=clean(value); if(!raw) return null;
  const parts=raw.split(',').map(x=>x.trim()).filter(Boolean);
  return parts.length>1 ? countryName(parts[parts.length-1]) : null;
}
function listTargets(lists:Array<{id:number;name:string}>,country:string|null):number[] {
  const general=lists.find(x=>x.name.trim().toLowerCase()==='general');
  if(!general) throw new Error('Required Listmonk list "General" is missing');
  if(!country) return [general.id];
  const target=lists.find(x=>x.name.trim().toLowerCase()===country.toLowerCase());
  if(!target) throw new Error('Required country Listmonk list is missing: '+country);
  return target.id===general.id?[general.id]:[general.id,target.id];
}
async function suppressed(email:string,domain:string):Promise<boolean> {
  const r=await pool.query(`SELECT 1 FROM suppression_list WHERE (email IS NOT NULL AND lower(email)=lower($1)) OR (domain IS NOT NULL AND lower(domain)=lower($2)) LIMIT 1`,[email,domain]);
  return r.rowCount>0;
}
async function mark(id:number,status:string,patch:Record<string,unknown>={}):Promise<void> {
  const fields={status,...(status==='processing'?{}:{lease_expires_at:null}),...patch,updated_at:new Date()};
  const keys=Object.keys(fields); const values=Object.values(fields);
  await pool.query(`UPDATE listmonk_source_syncs SET ${keys.map((k,i)=>`${k}=$${i+2}`).join(',')} WHERE id=$1`,[id,...values]);
}
async function processRow(row:{id:number;payload:Payload;email:string|null},lists:Array<{id:number;name:string}>):Promise<void> {
  const email=emailOf(row.payload.email);
  if(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { await mark(row.id,'skipped',{last_error:'Missing or invalid email'}); return; }
  const domain=email.split('@').pop()!;
  if(await suppressed(email,domain)) { await mark(row.id,'suppressed',{email,last_error:'Suppression list match'}); return; }
  const country=countryName(row.payload.country) ?? countryFromLocation(row.payload.location);
  const targetListIds=listTargets(lists,country);
  const name=[clean(row.payload.firstname),clean(row.payload.lastname)].filter(Boolean).join(' ') ||
    clean(row.payload.full_name) || clean(row.payload.company) || clean(row.payload.company_name) || email;
  const attribs:Record<string,string|number|null> = {
    source: row.payload.source === 'LeadPulse' ? 'LeadPulse' : 'Remote MariaDB',
    company: clean(row.payload.company) ?? clean(row.payload.company_name),
    website: clean(row.payload.website), title: clean(row.payload.title) ?? clean(row.payload.job_title),
    industry: clean(row.payload.industry), city: clean(row.payload.city) ?? clean(row.payload.location),
    country, linkedin: clean(row.payload.linkedin) ?? clean(row.payload.linkedin_url),
    employees: clean(row.payload.employees) ?? clean(row.payload.employee_count),
  };
  const subscriberId=await upsertListmonkSubscriber({email,name,listIds:targetListIds,attribs});
  await mark(row.id,'synced',{email,listmonk_subscriber_id:subscriberId,synced_at:new Date(),lease_expires_at:null,next_attempt_at:null,last_error:null});
}
async function retryRows(source:Source,limit:number,lists:Array<{id:number;name:string}>):Promise<number> {
  const result=await pool.query(`SELECT id,payload,email FROM listmonk_source_syncs
    WHERE source=$1 AND status IN ('pending','failed') AND COALESCE(next_attempt_at,'-infinity'::timestamptz)<=NOW()
    ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED`,[source,limit]);
  let completed=0;
  for(const row of result.rows) {
    await pool.query(`UPDATE listmonk_source_syncs SET status='processing',attempts=attempts+1,
      lease_expires_at=NOW()+INTERVAL '2 minutes',updated_at=NOW() WHERE id=$1`,[row.id]);
    try { await processRow(row,lists); completed++; }
    catch(error) {
      const attempts=Number((await pool.query('SELECT attempts,max_attempts FROM listmonk_source_syncs WHERE id=$1',[row.id])).rows[0].attempts);
      const max=Number((await pool.query('SELECT max_attempts FROM listmonk_source_syncs WHERE id=$1',[row.id])).rows[0].max_attempts);
      const dead=attempts>=max;
      await mark(row.id,dead?'dead_letter':'failed',{lease_expires_at:null,next_attempt_at:dead?null:new Date(Date.now()+Math.min(3600000,15000*2**Math.min(attempts-1,8))),last_error:error instanceof Error?error.message.slice(0,500):'Listmonk sync failed'});
    }
  }
  return completed;
}
async function enqueueLocal(batch:number):Promise<void> {
  await pool.query(`INSERT INTO listmonk_source_syncs(source,source_record_id,payload,email)
    SELECT 'local_leadpulse',e.id::text,
      jsonb_build_object('email',e.email,'domain',e.domain,'full_name',e.full_name,'job_title',e.job_title,
        'company_name',e.company_name,'industry',e.industry,'location',e.location,'linkedin_url',e.linkedin_url,
        'employee_count',e.employee_count,'source','LeadPulse'),e.email
    FROM extracted_emails e
    WHERE e.status IN ('valid','enriched') AND NOT EXISTS (
      SELECT 1 FROM listmonk_source_syncs s WHERE s.source='local_leadpulse' AND s.source_record_id=e.id::text
    )
    ORDER BY e.id LIMIT $1 ON CONFLICT(source,source_record_id) DO NOTHING`,[batch]);
}
async function enqueueRemote(batch:number):Promise<void> {
  const settings=(await pool.query(`SELECT source_db_engine,source_db_host,source_db_port,source_db_name,source_db_schema,
    source_db_table,source_db_user,source_db_pass_enc,source_db_ssl,source_field_mapping FROM system_settings WHERE id=1`)).rows[0];
  if(!settings?.source_db_host || !settings.source_db_name || !settings.source_db_user || !settings.source_db_pass_enc) throw new Error('Remote source connector is not configured');
  const mapping=(settings.source_field_mapping && typeof settings.source_field_mapping==='object')?settings.source_field_mapping as Record<string,string>:{};
  const idColumn=mapping.id || 'id'; const emailColumn=mapping.email;
  if(settings.source_db_engine!=='mysql' && settings.source_db_engine!=='postgres') throw new Error('Unsupported remote source database engine');
  if(!/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(String(settings.source_db_table)) || !/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(idColumn)) throw new Error('Invalid remote source table or ID mapping');
  if(!emailColumn) throw new Error('Remote source field mapping must include email');
  const allowed=/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/;
  const columns:Record<string,string|undefined>={id:idColumn,email:emailColumn,company:mapping.company,website:mapping.website,firstname:mapping.firstname,lastname:mapping.lastname,title:mapping.title,industry:mapping.industry,city:mapping.city,company_city:mapping.company_city,country:mapping.country,linkedin:mapping.person_linkedin_url || mapping.linkedin,employees:mapping.employees};
  for(const [key,col] of Object.entries(columns)) if(col && !allowed.test(col)) throw new Error('Invalid mapped source column: '+key);
  const cursor=(await pool.query(`SELECT last_source_record_id FROM listmonk_source_cursors WHERE source='remote_mariadb'`)).rows[0]?.last_source_record_id ?? '0';
  const quote=(v:string)=>'`'+v+'`';
  const table=quote(String(settings.source_db_table));
  const projection=Object.entries(columns).filter(([,v])=>v).map(([k,v])=>`${quote(v!)} AS ${quote(k)}`).join(',');
  let rows:Payload[]=[];
  if(settings.source_db_engine==='postgres') {
    const client=new Client({host:settings.source_db_host,port:Number(settings.source_db_port),database:settings.source_db_name,user:settings.source_db_user,password:decryptSecret(settings.source_db_pass_enc),ssl:settings.source_db_ssl?{rejectUnauthorized:false}:false,connectionTimeoutMillis:10000});
    await client.connect();
    try {
      const schema=settings.source_db_schema ? '"'+String(settings.source_db_schema).replace(/"/g,'""')+'".' : '';
      const pgTable=schema+'"'+String(settings.source_db_table).replace(/"/g,'""')+'"';
      const pgProjection=Object.entries(columns).filter(([,v])=>v).map(([k,v])=>'"'+String(v).replace(/"/g,'""')+'" AS "'+k+'"').join(',');
      const q=await client.query(`SELECT ${pgProjection} FROM ${pgTable} WHERE "${idColumn}"::bigint > $1::bigint ORDER BY "${idColumn}" ASC LIMIT $2`,[cursor,batch]);
      rows=q.rows;
    } finally { await client.end(); }
  } else {
    const source=await mysql.createConnection({host:settings.source_db_host,port:Number(settings.source_db_port),database:settings.source_db_name,user:settings.source_db_user,password:decryptSecret(settings.source_db_pass_enc),ssl:settings.source_db_ssl?{}:undefined,connectTimeout:10000,multipleStatements:false});
    try {
      const [found]=await source.query(`SELECT ${projection} FROM ${table} WHERE ${quote(idColumn)} > ? ORDER BY ${quote(idColumn)} ASC LIMIT ?`,[cursor,batch]) as [Payload[],unknown];
      rows=found;
    } finally { await source.end(); }
  }
  if(!rows.length) return;
  for(const row of rows) {
    const sourceId=String(row.id);
    await pool.query(`INSERT INTO listmonk_source_syncs(source,source_record_id,payload,email)
      VALUES('remote_mariadb',$1,$2::jsonb,$3) ON CONFLICT(source,source_record_id) DO NOTHING`,
      [sourceId,JSON.stringify({...row,source:'Remote MariaDB'}),clean(row.email)]);
    await pool.query(`UPDATE listmonk_source_cursors SET last_source_record_id=$1,updated_at=NOW() WHERE source='remote_mariadb'`,[sourceId]);
  }
}
async function dailyRemaining(source:Source,limit:number):Promise<number> {
  if(limit===0) return Number.MAX_SAFE_INTEGER;
  const r=await pool.query(`SELECT COUNT(*)::int AS count FROM listmonk_source_syncs WHERE source=$1 AND status='synced' AND synced_at::date=CURRENT_DATE`,[source]);
  return Math.max(0,limit-Number(r.rows[0].count));
}
export async function runListmonkSyncWorker(source:Source):Promise<void> {
  if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const lockId=source==='remote_mariadb'?724190032:724190033;
  const lockClient=await pool.connect();
  let stopping=false;
  process.on('SIGINT',()=>{stopping=true;}); process.on('SIGTERM',()=>{stopping=true;});
  try {
    const lock=await lockClient.query('SELECT pg_try_advisory_lock($1) AS locked',[lockId]);
    if(!lock.rows[0]?.locked) throw new Error('Another '+source+' worker already holds the lock');
    const once=process.argv.includes('--once');
    while(!stopping) {
      await pool.query("UPDATE listmonk_source_syncs SET status=CASE WHEN attempts>=max_attempts THEN 'dead_letter' ELSE 'failed' END,lease_expires_at=NULL,next_attempt_at=CASE WHEN attempts>=max_attempts THEN NULL ELSE NOW() END,last_error='Recovered expired sync lease',updated_at=NOW() WHERE source=$1 AND status='processing' AND lease_expires_at<=NOW()",[source]);
      const config=(await pool.query('SELECT listmonk_remote_daily_limit,listmonk_local_daily_limit,listmonk_sync_batch_size FROM system_settings WHERE id=1')).rows[0];
      if(!config) throw new Error('System settings are not initialized');
      const limit=Number(source==='remote_mariadb'?config.listmonk_remote_daily_limit:config.listmonk_local_daily_limit);
      const batch=Math.max(1,Math.min(1000,Number(config.listmonk_sync_batch_size)||100));
      let remaining=await dailyRemaining(source,limit);
      if(remaining<=0) { if(once) break; await sleep(30000); continue; }
      const queuedResult=await pool.query(\"SELECT COUNT(*)::int AS count FROM listmonk_source_syncs WHERE source=$1 AND status IN ('pending','failed','processing')\",[source]);
      const queued=Number(queuedResult.rows[0].count);
      const capacity=Math.max(0,batch-queued);
      if(capacity>0) { if(source==='remote_mariadb') await enqueueRemote(Math.min(capacity,remaining)); else await enqueueLocal(Math.min(capacity,remaining)); }
      const lists=await getListmonkLists();
      const worked=await retryRows(source,Math.min(batch,remaining),lists);
      remaining=await dailyRemaining(source,limit);
      if(once) break;
      if(worked===0 && remaining>0) await sleep(10000);
    }
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)',[lockId]).catch(()=>undefined);
    lockClient.release(); await pool.end();
  }
}
