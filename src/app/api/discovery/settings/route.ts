import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { encryptSecret } from '../../../../security';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:NextRequest) {
 const pool=createDatabasePool();
 try {
  const user=await authenticateRequest(pool,request.headers.get('cookie'));
  if(!user) return NextResponse.json({error:'Unauthorized'},{status:401});
  if(user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
  const r=await pool.query(`SELECT discovery_enabled,discovery_website_mode,discovery_dry_run,
    serper_enabled,serper_daily_request_cap,serper_daily_spend_cap,serper_cost_per_request_usd,
    serper_paused,serper_pause_reason,serper_requests_today,serper_spend_today,serper_usage_date,
    (serper_api_key_enc IS NOT NULL) AS has_api_key
    FROM system_settings WHERE id=1`);
  if(!r.rowCount) return NextResponse.json({error:'Settings not initialized'},{status:503});
  return NextResponse.json(r.rows[0],{headers:{'Cache-Control':'no-store'}});
 } catch { return NextResponse.json({error:'Unable to load discovery settings'},{status:500}); }
 finally { await pool.end(); }
}

export async function PUT(request:NextRequest) {
 if(!isSameOriginRequest(request)) return NextResponse.json({error:'Forbidden'},{status:403});
 const pool=createDatabasePool();
 try {
  const user=await authenticateRequest(pool,request.headers.get('cookie'));
  if(!user) return NextResponse.json({error:'Unauthorized'},{status:401});
  if(user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
  const body:unknown=await request.json();
  if(!body||typeof body!=='object'||Array.isArray(body)) return NextResponse.json({error:'Invalid settings'},{status:400});
  const v=body as Record<string,unknown>;
  const mode=v.discovery_website_mode??'skip_serper_if_website_exists';
  if(!['skip_serper_if_website_exists','run_both'].includes(String(mode))) throw new Error('Invalid website mode');
  for(const key of ['serper_daily_request_cap'] as const) if(v[key]!==undefined&&(!Number.isInteger(v[key])||Number(v[key])<0)) throw new Error(key+' must be a non-negative integer');
  for(const key of ['serper_daily_spend_cap','serper_cost_per_request_usd'] as const) if(v[key]!==undefined&&(!Number.isFinite(Number(v[key]))||Number(v[key])<0)) throw new Error(key+' must be non-negative');
  for(const key of ['discovery_enabled','discovery_dry_run','serper_enabled'] as const) if(v[key]!==undefined&&typeof v[key]!=='boolean') throw new Error(key+' must be boolean');
  if(v.api_key!==undefined&&(typeof v.api_key!=='string'||v.api_key.length>4096)) throw new Error('api_key must be a string <=4096 characters');
  if(v.clear_api_key!==undefined&&typeof v.clear_api_key!=='boolean') throw new Error('clear_api_key must be boolean');
  if(v.api_key&&v.clear_api_key) throw new Error('Do not set and clear the API key together');
  const encrypted=v.api_key?encryptSecret(v.api_key as string):null;
  const result=await pool.query(`UPDATE system_settings SET
    discovery_enabled=COALESCE($1,discovery_enabled),
    discovery_website_mode=$2,
    discovery_dry_run=COALESCE($3,discovery_dry_run),
    serper_enabled=COALESCE($4,serper_enabled),
    serper_daily_request_cap=COALESCE($5,serper_daily_request_cap),
    serper_daily_spend_cap=COALESCE($6,serper_daily_spend_cap),
    serper_cost_per_request_usd=COALESCE($7,serper_cost_per_request_usd),
    serper_api_key_enc=CASE WHEN $8 THEN NULL WHEN $9::text IS NOT NULL THEN $9 ELSE serper_api_key_enc END,
    serper_paused=CASE WHEN $10 THEN FALSE WHEN $11 THEN TRUE ELSE serper_paused END,
    serper_pause_reason=CASE WHEN $10 THEN NULL WHEN $11 THEN COALESCE(NULLIF($12::text,''),'Paused by administrator') ELSE serper_pause_reason END,
    updated_at=NOW() WHERE id=1
    RETURNING discovery_enabled,discovery_website_mode,discovery_dry_run,serper_enabled,
    serper_daily_request_cap,serper_daily_spend_cap,serper_cost_per_request_usd,
    serper_paused,serper_pause_reason,(serper_api_key_enc IS NOT NULL) AS has_api_key`,
    [v.discovery_enabled??null,mode,v.discovery_dry_run??null,v.serper_enabled??null,
     v.serper_daily_request_cap??null,v.serper_daily_spend_cap??null,v.serper_cost_per_request_usd??null,
     v.clear_api_key===true,encrypted,v.resume_serper===true,v.pause_serper===true,typeof v.pause_reason==='string'?v.pause_reason.slice(0,250):null]);
  if(!result.rowCount) return NextResponse.json({error:'Settings not initialized'},{status:503});
  return NextResponse.json(result.rows[0],{headers:{'Cache-Control':'no-store'}});
 } catch(error) { return NextResponse.json({error:error instanceof Error?error.message:'Unable to save settings'},{status:400}); }
 finally { await pool.end(); }
}
