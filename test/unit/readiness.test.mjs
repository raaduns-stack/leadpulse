import test from 'node:test';
import assert from 'node:assert/strict';
import { isDatabaseReady } from '../../src/readiness.ts';
test('readiness passes only when all migration tables exist', async () => {
 const pool={async query(sql){assert.match(sql,/to_regclass\('public\.users'\)/);assert.match(sql,/to_regclass\('public\.user_sessions'\)/);assert.match(sql,/to_regclass\('public\.login_attempt_limits'\)/);return {rows:[{users:true,user_sessions:true,login_attempt_limits:true}]};}};
 assert.equal(await isDatabaseReady(pool),true);
});
test('readiness fails closed when a required table is absent', async () => { const pool={async query(){return {rows:[{users:true,user_sessions:true,login_attempt_limits:false}]};}}; assert.equal(await isDatabaseReady(pool),false); });
test('readiness fails closed when no schema state is returned', async () => { const pool={async query(){return {rows:[]};}}; assert.equal(await isDatabaseReady(pool),false); });
