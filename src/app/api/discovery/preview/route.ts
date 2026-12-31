import {NextRequest,NextResponse} from 'next/server';import {authenticateRequest} from '../../../../auth';import {createDatabasePool} from '../../../../db';import {isSameOriginRequest} from '../../../../csrf';import {renderQueryTemplate,ruleMatches,normalizeWebsite,type RecordValues} from '../../../../discovery/serper';
export const runtime='nodejs';export async function POST(req:NextRequest){
 if(!isSameOriginRequest(req))return NextResponse.json({error:'Forbidden'},{status:403});
 const p=createDatabasePool();
 try{
  const user=await authenticateRequest(p,req.headers.get('cookie'));if(!user)return NextResponse.json({error:'Unauthorized'},{status:401});if(user.role!=='admin')return NextResponse.json({error:'Forbidden'},{status:403});
  const [settings,rules]=await Promise.all([p.query('SELECT source_db_engine,source_db_host,source_db_port,source_db_name,source_db_schema,source_db_table,source_db_user,source_db_pass_enc,source_db_ssl,source_field_mapping,discovery_website_mode FROM system_settings WHERE id=1'),p.query('SELECT id,name,priority,query_template,when_conditions,stop_on_match,max_queries_per_record,seed_hop_depth FROM serper_query_rules WHERE is_active=TRUE ORDER BY priority,id')]);
  if(!settings.rowCount)return NextResponse.json({error:'Settings missing'},{status:503});
  const c=settings.rows[0];const mapping=typeof c.source_field_mapping==='string'?JSON.parse(c.source_field_mapping):c.source_field_mapping;
  const cols=Object.entries(mapping??{}).filter(([k,v])=>['id','email','company','firstname','lastname','title','industry','city','company_city','country','website'].includes(k)&&typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(v as string));
  if(!/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(c.source_db_table)|| (c.source_db_schema && !/^[A-Za-z_][A-Za-z0-9_$]{0,127}$/.test(c.source_db_schema)))return NextResponse.json({error:'Invalid source table/schema identifier'},{status:400});if(!cols.some(([k])=>k==='id'))return NextResponse.json({error:'Source id mapping is required'},{status:409});
  const {resolvePublicDatabaseHost}=await import('../../../../sourceNetwork.ts');const {decryptSecret}=await import('../../../../security.ts');const host=await resolvePublicDatabaseHost(c.source_db_host);const password=decryptSecret(c.source_db_pass_enc);
  const selected=cols.map(([k,v])=>c.source_db_engine==='mysql'?`\`${v}\` AS \`${k}\``:`"${v}" AS "${k}"`).join(',');let records:Record<string,unknown>[]=[];
  if(c.source_db_engine==='mysql'){
   const mysql=await import('mysql2/promise');const conn=await mysql.createConnection({host:host.address,port:c.source_db_port,database:c.source_db_name,user:c.source_db_user,password,ssl:c.source_db_ssl?{rejectUnauthorized:true}:undefined,connectTimeout:5000,multipleStatements:false});
   try{await conn.query('START TRANSACTION READ ONLY');const [rows]=await conn.query(`SELECT ${selected} FROM \`${c.source_db_table}\` ORDER BY \`${mapping.id}\` LIMIT 10`);records=rows as Record<string,unknown>[];await conn.rollback();}finally{await conn.end();}
  }else{
   const {Client}=await import('pg');const conn=new Client({host:host.address,port:c.source_db_port,database:c.source_db_name,user:c.source_db_user,password,ssl:c.source_db_ssl?{rejectUnauthorized:true,servername:host.servername||undefined}:false,connectionTimeoutMillis:5000});await conn.connect();
   const table=`${c.source_db_schema?`"${c.source_db_schema}".`:''}"${c.source_db_table}"`;
   try{await conn.query('BEGIN READ ONLY');const result=await conn.query(`SELECT ${selected} FROM ${table} ORDER BY "${mapping.id}" LIMIT 10`);records=result.rows;await conn.query('ROLLBACK');}finally{await conn.end();}
  }
  const preview=records.map(record=>({recordId:String(record.id),website:normalizeWebsite(record.website),rules:rules.rows.filter(rule=>ruleMatches(rule,record as RecordValues)).map(rule=>({id:rule.id,name:rule.name,query:renderQueryTemplate(rule.query_template,record as RecordValues),hopDepth:rule.seed_hop_depth})).filter(rule=>rule.query)}));
  return NextResponse.json({preview,websiteMode:c.discovery_website_mode},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'Unable to generate discovery preview. Verify source connector and field mapping.'},{status:502});}finally{await p.end();}
}
