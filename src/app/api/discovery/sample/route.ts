import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { fetchSourceRecordById, matchesRuleConditions, renderQueryTemplate } from '../../../../discovery/engine';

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
    const settings=await pool.query('SELECT discovery_dry_run FROM system_settings WHERE id=1');
    if(!settings.rows[0]?.discovery_dry_run) return NextResponse.json({error:'Sampling is available only while discovery dry-run is enabled'},{status:409});
    let requested=5;
    try {
      const body:unknown=await request.json();
      if(body&&typeof body==='object'&&!Array.isArray(body)&&'limit' in body) requested=Number((body as {limit:unknown}).limit);
    } catch { /* default to five */ }
    if(!Number.isInteger(requested)||requested<5||requested>10) return NextResponse.json({error:'limit must be between 5 and 10'},{status:400});
    const ids=await pool.query(`SELECT client_record_id::text AS id FROM client_record_claims
      WHERE status='unclaimed' ORDER BY random_bucket,client_record_id LIMIT $1`,[requested]);
    const rules=await pool.query(`SELECT id,name,query_template,when_conditions,priority FROM serper_query_rules
      WHERE is_active=TRUE ORDER BY priority,id`);
    const samples=[];
    for(const item of ids.rows) {
      const record=await fetchSourceRecordById(pool,String(item.id));
      if(!record) { samples.push({id:String(item.id),status:'source_record_missing',previews:[]}); continue; }
      const previews=rules.rows.map((rule: {id:string|number;name:string;query_template:string;when_conditions:unknown})=>{
        const rendered=renderQueryTemplate(rule.query_template,record);
        return {ruleId:Number(rule.id),ruleName:rule.name,matches:matchesRuleConditions(rule.when_conditions,record),
          query:rendered.query,droppedTokens:rendered.droppedClauses};
      });
      samples.push({id:record.id,company:record.company??null,website:record.website??null,status:'previewed',previews});
    }
    return NextResponse.json({dryRun:true,requested,sampled:samples.length,samples,serperCalls:0,sourceWrites:0},
      {headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({error:'Dry-run sampling failed. Verify the saved source connector and field mapping.'},
      {status:502,headers:{'Cache-Control':'no-store'}});
  } finally { await pool.end(); }
}
