import { createHash } from 'node:crypto';
import { findBlacklistMatch } from '../services/leadBlacklist.ts';
import mysql from 'mysql2/promise';
import pg from 'pg';
import { createDatabasePool } from '../db.ts';
import { decryptSecret } from '../security.ts';
import { resolvePublicDatabaseHost } from '../sourceNetwork.ts';
import { normalizedEmail, upsertSubscriberToLists } from './listmonkSyncCommon.ts';

const {Client}=pg;
const DAILY_LIMIT=2000;
const BATCH_SIZE=100;
const POLL_MS=10000;
const OWNER_LOCK=724190033;
const pool=createDatabasePool();
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
type SourceConfig={
  source_db_engine:'mysql'|'postgres';source_db_host:string;source_db_port:number;
  source_db_name:string;source_db_schema:string|null;source_db_table:string;
  source_db_user:string;source_db_pass_enc:string;source_db_ssl:boolean;
  source_field_mapping:Record<string,string>|string;
};
type SourceRow={source_id:string|number;email:string|null;company:string|null;website:string|null;
  firstname:string|null;lastname:string|null;title:string|null;industry:string|null;
  city:string|null;company_city:string|null;country:string|null;linkedin:string|null;employees:string|number|null};

function identifier(value:string,quote:'mysql'|'postgres'):string{
  if(!/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(value))throw new Error('Invalid source field mapping identifier');
  const mark=quote==='mysql'?'\`':'"';
  return mark+value+mark;
}
function mappingOf(value:SourceConfig['source_field_mapping']):Record<string,string>{
  if(value&&typeof value==='object'&&!Array.isArray(value))return value;
  if(typeof value==='string'){try{return JSON.parse(value) as Record<string,string>;}catch{}}
  return {};
}
function sourceColumns(config:SourceConfig,engine:'mysql'|'postgres'):string{
  const mapping=mappingOf(config.source_field_mapping);
  const id=mapping.id||'id',email=mapping.email||'email';
  const fields=['id','email','company','website','firstname','lastname','title','industry','city','company_city','country','linkedin','employees'];
  const selected=fields.map(token=>{
    const column=token==='id'?id:token==='email'?email:mapping[token];
    return column?identifier(column,engine)+' AS '+identifier(token==='id'?'source_id':token,engine):'NULL AS '+identifier(token,engine);
  });
  return selected.join(',');
}
async function readRemoteBatch(config:SourceConfig,cursor:string|null,limit:number):Promise<SourceRow[]>{
  const host=await resolvePublicDatabaseHost(config.source_db_host);
  const table=identifier(config.source_db_table,config.source_db_engine);
  const qualified=config.source_db_engine==='postgres'&&config.source_db_schema
    ?identifier(config.source_db_schema,'postgres')+'.'+table:table;
  const mapping=mappingOf(config.source_field_mapping);
  const idColumn=identifier(mapping.id||'id',config.source_db_engine);
  const select=sourceColumns(config,config.source_db_engine);
  if(config.source_db_engine==='mysql'){
    const connection=await mysql.createConnection({
      host:host.address,port:Number(config.source_db_port),database:config.source_db_name,
      user:config.source_db_user,password:decryptSecret(config.source_db_pass_enc),
      ssl:config.source_db_ssl?{rejectUnauthorized:true,...(host.servername?{servername:host.servername}:{})}:undefined,
      connectTimeout:10000,multipleStatements:false,
    });
    try{
      await connection.query('START TRANSACTION READ ONLY');
      const sql=`SELECT ${select} FROM ${qualified} ${cursor?'WHERE '+idColumn+' > ?':''} ORDER BY ${idColumn} ASC LIMIT ?`;
      const [rows]=await connection.execute(sql,cursor?[cursor,limit]:[limit]);
      await connection.rollback();
      return rows as SourceRow[];
    }catch(error){await connection.rollback().catch(()=>undefined);throw error;}
    finally{await connection.end();}
  }
  const client=new Client({
    host:host.address,port:Number(config.source_db_port),database:config.source_db_name,
    user:config.source_db_user,password:decryptSecret(config.source_db_pass_enc),
    ssl:config.source_db_ssl?{rejectUnauthorized:true,...(host.servername?{servername:host.servername}:{})}:false,
    connectionTimeoutMillis:10000,statement_timeout:15000,
  });
  await client.connect();
  try{
    await client.query('BEGIN READ ONLY');
    const sql=`SELECT ${select} FROM ${qualified} ${cursor?'WHERE '+idColumn+' > $1':''} ORDER BY ${idColumn} ASC LIMIT $${cursor?'2':'1'}`;
    const result=await client.query(sql,cursor?[cursor,limit]:[limit]);
    await client.query('ROLLBACK');
    return result.rows as SourceRow[];
  }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
  finally{await client.end();}
}
async function dailyUsed():Promise<number>{
  const r=await pool.query("SELECT records_synced FROM listmonk_sync_daily_usage WHERE source='remote' AND usage_date=CURRENT_DATE");
  return Number(r.rows[0]?.records_synced??0);
}
async function cursorValue():Promise<string|null>{
  const r=await pool.query("SELECT last_source_record_id FROM listmonk_sync_worker_state WHERE worker_name='remote'");
  return r.rows[0]?.last_source_record_id??null;
}
async function advanceCursor(id:string|null):Promise<void>{
  await pool.query("UPDATE listmonk_sync_worker_state SET last_source_record_id=$1,updated_at=NOW() WHERE worker_name='remote'",[id]);
}
async function markTerminal(id:string,key:string,status:'suppressed'|'skipped',reason:string|null=null):Promise<void>{
  await pool.query(`INSERT INTO listmonk_remote_syncs(source_record_id,idempotency_key,status,last_error)
    VALUES($1,$2,$3,$4) ON CONFLICT(source_record_id) DO UPDATE SET status=EXCLUDED.status,
    lease_expires_at=NULL,last_error=EXCLUDED.last_error,updated_at=NOW()`,[id,key,status,reason]);
}
async function processRow(row:SourceRow):Promise<'synced'|'skipped'|'failed'>{
  const id=String(row.source_id);
  const key=createHash('sha256').update('leadpulse:listmonk:remote:'+id).digest('hex');
  const existing=await pool.query('SELECT id,status,attempts,max_attempts,next_attempt_at FROM listmonk_remote_syncs WHERE source_record_id=$1',[id]);
  const old=existing.rows[0];
  if(old&&['synced','suppressed','skipped','dead_letter'].includes(old.status))return 'skipped';
  if(old?.next_attempt_at&&new Date(old.next_attempt_at).getTime()>Date.now())return 'failed';
  const email=normalizedEmail(row.email);
  if(!email){await markTerminal(id,key,'skipped');return 'skipped';}
  const claim=await pool.query(`INSERT INTO listmonk_remote_syncs(source_record_id,idempotency_key,status,attempts,lease_expires_at)
    VALUES($1,$2,'processing',1,NOW()+INTERVAL '2 minutes')
    ON CONFLICT(source_record_id) DO UPDATE SET status='processing',
      attempts=listmonk_remote_syncs.attempts+1,lease_expires_at=NOW()+INTERVAL '2 minutes',
      next_attempt_at=NULL,last_error=NULL,updated_at=NOW()
    WHERE listmonk_remote_syncs.status NOT IN ('synced','suppressed','skipped','dead_letter')
    RETURNING id,attempts,max_attempts`,[id,key]);
  if(!claim.rowCount)return 'skipped';
  const sync=claim.rows[0];
  try{
    const domain=email.split('@')[1];
    const blocked=await pool.query(`SELECT 1 FROM suppression_list
      WHERE (email IS NOT NULL AND lower(email)=lower($1))
         OR (domain IS NOT NULL AND lower(domain)=lower($2)) LIMIT 1`,[email,domain]);
    if(blocked.rowCount){await markTerminal(id,key,'suppressed');return 'skipped';}
    const name=[row.firstname,row.lastname].filter(v=>typeof v==='string'&&v.trim()).join(' ').trim()||row.company?.trim()||email;
    const blacklist=await findBlacklistMatch(pool,email,domain);
    if(blacklist){
      await markTerminal(id,key,'skipped',`Admin blacklist ${blacklist.kind}: ${blacklist.pattern} — ${blacklist.reason}`);
      return 'skipped';
    }
    const subscriberId=await upsertSubscriberToLists({
      email,name,country:row.country,
      attribs:{domain,company:row.company,website:row.website,job_title:row.title,industry:row.industry,
        city:row.city,company_city:row.company_city,linkedin:row.linkedin,employees:row.employees==null?null:String(row.employees),
        source:'Remote MariaDB'},
    });
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`UPDATE listmonk_remote_syncs SET status='synced',listmonk_subscriber_id=$2,
        country=$3,lease_expires_at=NULL,next_attempt_at=NULL,synced_at=NOW(),last_error=NULL,updated_at=NOW() WHERE id=$1`,
        [sync.id,subscriberId,row.country]);
      await client.query(`INSERT INTO listmonk_sync_daily_usage(source,usage_date,records_synced)
        VALUES('remote',CURRENT_DATE,1) ON CONFLICT(source,usage_date) DO UPDATE
        SET records_synced=listmonk_sync_daily_usage.records_synced+1,updated_at=NOW()`);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
    finally{client.release();}
    return 'synced';
  }catch(error){
    const dead=Number(sync.attempts)>=Number(sync.max_attempts);
    const message=error instanceof Error?error.message.slice(0,500):'Remote Listmonk sync failed';
    await pool.query(`UPDATE listmonk_remote_syncs SET status=$2,lease_expires_at=NULL,
      next_attempt_at=CASE WHEN $3 THEN NULL ELSE NOW()+make_interval(secs=>LEAST(3600,15*power(2,LEAST($4,8)))::int) END,
      last_error=$5,updated_at=NOW() WHERE id=$1`,[sync.id,dead?'dead_letter':'failed',dead,Number(sync.attempts)-1,message]);
    return 'failed';
  }
}
async function loadConfig():Promise<SourceConfig>{
  const r=await pool.query(`SELECT source_db_engine,source_db_host,source_db_port,source_db_name,source_db_schema,
    source_db_table,source_db_user,source_db_pass_enc,source_db_ssl,source_field_mapping FROM system_settings WHERE id=1`);
  const config=r.rows[0] as SourceConfig|undefined;
  if(!config?.source_db_host||!config.source_db_name||!config.source_db_user||!config.source_db_pass_enc)
    throw new Error('Remote source connector is not configured');
  if(config.source_db_engine!=='mysql'&&config.source_db_engine!=='postgres')throw new Error('Unsupported source database engine');
  return config;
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
      const used=await dailyUsed(),remaining=Math.max(0,DAILY_LIMIT-used);
      if(remaining>0){
        const config=await loadConfig();
        const cursor=await cursorValue();
        const rows=await readRemoteBatch(config,cursor,Math.min(BATCH_SIZE,remaining));
        // Keep the high-water mark at the last examined source ID. Resetting it at
        // end-of-table would repeatedly rescan the entire read-only source dataset.
        for(const row of rows){
          if(stopping)break;
          const id=String(row.source_id);
          const result=await processRow(row);
          if(result==='failed')break;
          await advanceCursor(id);
          if(await dailyUsed()>=DAILY_LIMIT)break;
        }
      }
    }finally{
      if(locked)await lockClient.query('SELECT pg_advisory_unlock($1)',[OWNER_LOCK]).catch(()=>undefined);
      lockClient.release();
    }
    if(once)break;
    await sleep(POLL_MS);
  }
}
main().catch(error=>{process.stderr.write('Remote MariaDB Listmonk sync worker stopped: '+(error instanceof Error?error.message:'unknown error')+'\n');process.exitCode=1;})
.finally(async()=>{await pool.end();});
