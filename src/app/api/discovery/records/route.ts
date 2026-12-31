import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { claimDiscoveryRecords, reapExpiredDiscoveryLeases } from '../../../../sourceIndexer';
import { runRecordDiscovery } from '../../../../discovery/serper';
export const runtime='nodejs'; export const dynamic='force-dynamic';
export async function POST(request:NextRequest){
 if(!isSameOriginRequest(request))return NextResponse.json({error:'Forbidden'},{status:403});
 const pool=createDatabasePool();
 try{
  const user=await authenticateRequest(pool,request.headers.get('cookie'));if(!user)return NextResponse.json({error:'Unauthorized'},{status:401});if(user.role!=='admin')return NextResponse.json({error:'Forbidden'},{status:403});
  const settings=await pool.query('SELECT discovery_enabled,discovery_claim_batch_size,discovery_lease_seconds FROM system_settings WHERE id=1');if(!settings.rowCount||!settings.rows[0].discovery_enabled)return NextResponse.json({error:'Discovery is disabled in admin settings'},{status:409});
  await reapExpiredDiscoveryLeases(pool,500); const id=`web-${user.id}-${process.pid}`; const claims=await claimDiscoveryRecords(pool,id,Math.min(500,Number(settings.rows[0].discovery_claim_batch_size)),Number(settings.rows[0].discovery_lease_seconds));
  if(!claims.length)return NextResponse.json({claimed:0,processed:0,suppressed:0,seeds:0,searches:0});
  const result=await runRecordDiscovery(pool,claims.map(x=>x.clientRecordId),id,Number(settings.rows[0].discovery_lease_seconds));return NextResponse.json({claimed:claims.length,...result},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Discovery execution failed'},{status:502});}finally{await pool.end();}
}
