import { NextRequest,NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../../auth';
import { createDatabasePool } from '../../../../../../db';
import { isSameOriginRequest } from '../../../../../../csrf';
import { matchesRuleConditions,renderQueryTemplate } from '../../../../../../discovery/engine';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(request:NextRequest) {
 if(!isSameOriginRequest(request)) return NextResponse.json({error:'Forbidden'},{status:403});
 const pool=createDatabasePool();
 try {
  const user=await authenticateRequest(pool,request.headers.get('cookie'));
  if(!user) return NextResponse.json({error:'Unauthorized'},{status:401});
  if(user.role!=='admin') return NextResponse.json({error:'Forbidden'},{status:403});
  const body:unknown=await request.json();
  if(!body||typeof body!=='object'||Array.isArray(body)) return NextResponse.json({error:'Invalid body'},{status:400});
  const v=body as Record<string,unknown>;
  if(!v.record||typeof v.record!=='object'||Array.isArray(v.record)||typeof v.query_template!=='string') return NextResponse.json({error:'record and query_template are required'},{status:400});
  const record=v.record as Record<string,unknown>;
  if(typeof record.id!=='string'||!/^[1-9][0-9]*$/.test(record.id)) return NextResponse.json({error:'record.id must be a positive integer string'},{status:400});
  const rendered=renderQueryTemplate(v.query_template,record as never);
  const conditions=v.when_conditions??{};
  return NextResponse.json({matches:matchesRuleConditions(conditions,record as never),query:rendered.query,droppedTokens:rendered.droppedClauses},{headers:{'Cache-Control':'no-store'}});
 } catch(error) { return NextResponse.json({error:error instanceof Error?error.message:'Preview failed'},{status:400}); }
 finally { await pool.end(); }
}
