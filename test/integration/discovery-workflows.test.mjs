import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import { addBulkSeeds, createKeywordCampaign, processRecordDiscovery, runKeywordCampaign } from '../../src/discovery/engine.ts';
import { encryptSecret } from '../../src/security.ts';

const {Pool}=pg;
async function migrate(pool) {
  for(const file of ['004_admin_settings_llm.sql','005_source_connector_dual_engine.sql','006_gate2_record_discovery.sql','007_gate2_discovery_workflows.sql','008_gate2_worker_telemetry.sql']) {
    await pool.query(await readFile(resolve(process.cwd(),'migrations',file),'utf8'));
  }
}

test('Gate 2 discovery enforces suppression-first, website-first, query caps and fallback seed dedupe',async()=>{
  assert.ok(process.env.DATABASE_URL,'CI DATABASE_URL must point to disposable PostgreSQL');
  process.env.MASTER_ENCRYPTION_KEY=Buffer.alloc(32,9).toString('base64');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,max:4});
  const stamp=BigInt(Date.now())*100000n;
  const ids=[stamp+901n,stamp+902n,stamp+903n];
  let calls=0;
  const mockSearch=async(query,options,key)=>{calls++;assert.equal(key,'ci-serper-key');return {organic:[{link:`https://found${calls}.example/team.pdf?ref=ci`}]};};
  try {
    await migrate(pool);
    await pool.query('INSERT INTO client_record_claims(client_record_id,random_bucket) VALUES ($1,1),($2,2)',ids.slice(0,2).map(String));
    await pool.query("INSERT INTO suppression_list(email,reason) VALUES ('blocked@blocked.example','test')");
    await pool.query(`UPDATE system_settings SET discovery_enabled=TRUE,discovery_dry_run=FALSE,
      discovery_website_mode='skip_serper_if_website_exists',serper_enabled=TRUE,serper_api_key_enc=$1,
      serper_daily_request_cap=10,serper_daily_spend_cap=10,serper_cost_per_request_usd=0.01,
      serper_paused=FALSE,serper_requests_today=0,serper_spend_today=0,serper_usage_date=CURRENT_DATE WHERE id=1`,
      [encryptSecret('ci-serper-key')]);
    const blocked=await processRecordDiscovery(pool,{id:ids[0].toString(),email:'blocked@blocked.example',website:'https://blocked.example'});
    assert.equal(blocked.status,'suppressed');assert.equal(calls,0);
    const noSearch=await processRecordDiscovery(pool,{id:ids[1].toString(),website:'https://website-first.example/about'});
    assert.equal(noSearch.websiteSeeds,1);assert.equal(noSearch.searchQueries,0);assert.equal(calls,0);
    const root=await pool.query('SELECT url FROM seed_urls WHERE source_client_id=$1',[ids[1].toString()]);
    assert.deepEqual(root.rows.map(r=>r.url),['https://website-first.example/']);
    await pool.query("UPDATE system_settings SET discovery_website_mode='run_both' WHERE id=1");
    const third=ids[2];await pool.query('INSERT INTO client_record_claims(client_record_id,random_bucket) VALUES ($1,3)',[third.toString()]);
    await pool.query(`INSERT INTO serper_query_rules(name,query_template,when_conditions,stop_on_match,max_queries_per_record,
      seed_hop_depth,daily_request_cap,serper_options) VALUES ('CI rule','{{company}} {{city}}','{}'::jsonb,TRUE,2,0,1,'{}'::jsonb)`);
    const processed=await processRecordDiscovery(pool,{id:third.toString(),company:'Fixture Co',city:'Cape Town',website:'https://third.example'},mockSearch);
    assert.equal(processed.searchQueries,1);assert.equal(calls,1);assert.equal(processed.droppedTokens.includes('city'),false);
    const searchUrls=await pool.query('SELECT url FROM seed_urls WHERE source_client_id=$1 ORDER BY url',[third.toString()]);
    assert.ok(searchUrls.rows.some(r=>r.url==='https://found1.example/team.pdf?ref=ci'));
    assert.ok(searchUrls.rows.some(r=>r.url==='https://found1.example/'));
    await pool.query("INSERT INTO suppression_list(domain,reason) VALUES ('blocked-bulk.example','test')");
    const bulk=await addBulkSeeds(pool,['https://bulk.example/staff.pdf','https://blocked-bulk.example/team','javascript:alert(1)']);
    assert.equal(bulk.inserted,2);assert.equal(bulk.suppressed,1);assert.equal(bulk.rejected,1);
    const campaignId=await createKeywordCampaign(pool,{keyword:'accountants Cape Town',countryCode:'za',scheduleType:'once'});
    const keywordResult=await runKeywordCampaign(pool,campaignId,mockSearch);
    assert.equal(keywordResult.queries,1);assert.ok(keywordResult.inserted>=1);
    const workerSchema=await pool.query("SELECT to_regclass('public.discovery_worker_runs') AS table_name");
    assert.ok(workerSchema.rows[0].table_name);
  } finally {
    await pool.query('DELETE FROM client_record_claims WHERE client_record_id=ANY($1::bigint[])',[ids.map(String)]).catch(()=>undefined);
    await pool.end();
  }
});
