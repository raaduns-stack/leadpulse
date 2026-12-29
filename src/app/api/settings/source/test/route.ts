import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';
import { decryptSecret } from '../../../../../security';
import { resolveSourceDestination } from '../../../../../sourceDestination';
import { sourceTlsOptions } from '../../../../../sourceTlsOptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({error:'Forbidden'},{status:403});
  if (process.env.SOURCE_CONNECTOR_LIVE_ACCESS_ENABLED !== 'true') return NextResponse.json({error:'Live source access is disabled by server policy'},{status:423});
  const pool=createDatabasePool();
  try {
    const user=await authenticateRequest(pool,request.headers.get('cookie'));
    if(!user) return NextResponse.json({error:'Unauthorized'},{status:401});
    if(user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
    const stored=await pool.query('SELECT source_db_engine,source_db_host,source_db_port,source_db_name,source_db_schema,source_db_table,source_db_user,source_db_pass_enc,source_db_ssl,source_field_mapping FROM system_settings WHERE id=1');
    if(stored.rowCount!==1) return NextResponse.json({error:'Settings are not initialized'},{status:503});
    const config=stored.rows[0];
    if(!config.source_db_host||!config.source_db_name||!config.source_db_user||!config.source_db_pass_enc)
      return NextResponse.json({error:'Save a complete source connector configuration before testing'},{status:400});
    const password=decryptSecret(config.source_db_pass_enc);
    const destination=await resolveSourceDestination(config.source_db_host);
    let columns:string[]=[];
    if(config.source_db_engine==='mysql') {
      const mysql=await import('mysql2/promise');
      const connection=await mysql.createConnection({host:destination.address,port:config.source_db_port,database:config.source_db_name,
        user:config.source_db_user,password,ssl:sourceTlsOptions(destination, config.source_db_ssl)||undefined,
        connectTimeout:5000,multipleStatements:false});
      try {
        await connection.query('START TRANSACTION READ ONLY');
        const [rows]=await connection.execute('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',[config.source_db_name,config.source_db_table]);
        columns=(rows as Array<{COLUMN_NAME:string}>).map(row=>row.COLUMN_NAME);
        await connection.rollback();
      } catch(error) { await connection.rollback().catch(()=>undefined); throw error; }
      finally { await connection.end(); }
    } else if(config.source_db_engine==='postgres') {
      const {Client}=await import('pg');
      const client=new Client({host:destination.address,port:config.source_db_port,database:config.source_db_name,
        user:config.source_db_user,password,ssl:sourceTlsOptions(destination, config.source_db_ssl),
        connectionTimeoutMillis:5000,statement_timeout:5000});
      await client.connect();
      try {
        await client.query('BEGIN READ ONLY');
        const result=await client.query('SELECT column_name FROM information_schema.columns WHERE table_catalog=$1 AND table_name=$2 AND ($3::text IS NULL OR table_schema=$3) ORDER BY ordinal_position',
          [config.source_db_name,config.source_db_table,config.source_db_schema]);
        columns=result.rows.map((row:{column_name:string})=>row.column_name);
        await client.query('ROLLBACK');
      } catch(error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
      finally { await client.end(); }
    } else return NextResponse.json({error:'Unsupported source database engine'},{status:400});
    if(!columns.length) return NextResponse.json({error:'Connected, but no columns were found for the configured table/schema'},{status:422});
    let mapping:Record<string,string>={};
    try { mapping=typeof config.source_field_mapping==='string'?JSON.parse(config.source_field_mapping):config.source_field_mapping??{}; } catch { /* invalid mapping is reported below */ }
    const columnSet=new Set(columns.map(column=>column.toLowerCase()));
    const mapped=Object.entries(mapping).filter((entry):entry is [string,string]=>typeof entry[1]==='string'&&entry[1].length>0);
    const missing=mapped.filter(([,column])=>!columnSet.has(column.toLowerCase())).map(([field,column])=>({field,column}));
    const mappingValidation={valid:typeof mapping.id==='string'&&columnSet.has(mapping.id.toLowerCase())&&missing.length===0,
      idMapped:typeof mapping.id==='string'&&columnSet.has(mapping.id.toLowerCase()),missing};
    return NextResponse.json({success:true,engine:config.source_db_engine,columns,mappingValidation},
      {headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({error:'Connection test failed. Check host, port, database, table, credentials and SSL settings.'},
      {status:502,headers:{'Cache-Control':'no-store'}});
  } finally { await pool.end(); }
}
