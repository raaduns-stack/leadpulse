import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function validateRule(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Rule must be an object');
  const v = value as Record<string,unknown>;
  if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 150) throw new Error('name is required (max 150)');
  if (typeof v.query_template !== 'string' || !v.query_template.trim() || v.query_template.length > 1000) throw new Error('query_template is required (max 1000)');
  if (!Number.isInteger(v.priority ?? 100) || Number(v.priority ?? 100) < 0 || Number(v.priority ?? 100) > 10000) throw new Error('priority must be 0-10000');
  if (!Number.isInteger(v.max_queries_per_record ?? 2) || Number(v.max_queries_per_record ?? 2) < 0 || Number(v.max_queries_per_record ?? 2) > 20) throw new Error('max_queries_per_record must be 0-20');
  if (!Number.isInteger(v.seed_hop_depth ?? 0) || Number(v.seed_hop_depth ?? 0) < 0 || Number(v.seed_hop_depth ?? 0) > 2) throw new Error('seed_hop_depth must be 0-2');
  if (!Number.isInteger(v.daily_request_cap ?? 500) || Number(v.daily_request_cap ?? 500) < 0) throw new Error('daily_request_cap must be non-negative');
  if (v.when_conditions !== undefined && (!v.when_conditions || typeof v.when_conditions !== 'object' || Array.isArray(v.when_conditions))) throw new Error('when_conditions must be an object');
  if (v.serper_options !== undefined && (!v.serper_options || typeof v.serper_options !== 'object' || Array.isArray(v.serper_options))) throw new Error('serper_options must be an object');
  return {
    name:v.name.trim(), query_template:v.query_template.trim(), priority:Number(v.priority ?? 100),
    max_queries_per_record:Number(v.max_queries_per_record ?? 2), seed_hop_depth:Number(v.seed_hop_depth ?? 0),
    daily_request_cap:Number(v.daily_request_cap ?? 500), when_conditions:v.when_conditions ?? {},
    serper_options:v.serper_options ?? {}, stop_on_match:v.stop_on_match !== false, is_active:v.is_active !== false,
  };
}

export async function GET(request: NextRequest) {
  const pool=createDatabasePool();
  try {
    const user=await authenticateRequest(pool,request.headers.get('cookie'));
    if (!user) return NextResponse.json({error:'Unauthorized'},{status:401});
    if (user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
    const result=await pool.query('SELECT id,name,priority,is_active,query_template,when_conditions,stop_on_match,max_queries_per_record,seed_hop_depth,serper_options,daily_request_cap FROM serper_query_rules ORDER BY priority,id');
    return NextResponse.json(result.rows,{headers:{'Cache-Control':'no-store'}});
  } catch { return NextResponse.json({error:'Unable to load query rules'},{status:500}); }
  finally { await pool.end(); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({error:'Forbidden'},{status:403});
  const pool=createDatabasePool();
  try {
    const user=await authenticateRequest(pool,request.headers.get('cookie'));
    if (!user) return NextResponse.json({error:'Unauthorized'},{status:401});
    if (user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
    const rule=validateRule(await request.json());
    const result=await pool.query(
      `INSERT INTO serper_query_rules
       (name,priority,is_active,query_template,when_conditions,stop_on_match,max_queries_per_record,seed_hop_depth,serper_options,daily_request_cap)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb,$10) RETURNING id`,
      [rule.name,rule.priority,rule.is_active,rule.query_template,JSON.stringify(rule.when_conditions),rule.stop_on_match,
       rule.max_queries_per_record,rule.seed_hop_depth,JSON.stringify(rule.serper_options),rule.daily_request_cap],
    );
    return NextResponse.json({id:result.rows[0].id},{status:201});
  } catch(error) {
    return NextResponse.json({error:error instanceof Error ? error.message : 'Unable to save rule'},{status:400});
  } finally { await pool.end(); }
}
