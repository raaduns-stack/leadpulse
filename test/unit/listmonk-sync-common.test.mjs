import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCountryName, normalizedEmail } from '../../src/workers/listmonkSyncCommon.ts';

test('country normalization maps common country codes and aliases to stable names',()=>{
  assert.equal(normalizeCountryName('za'),'South Africa');
  assert.equal(normalizeCountryName('USA'),'United States');
  assert.equal(normalizeCountryName('United States of America'),'United States');
  assert.equal(normalizeCountryName('canada'),'Canada');
  assert.equal(normalizeCountryName(''),null);
});

test('subscriber email identity is trimmed and case-normalized',()=>{
  assert.equal(normalizedEmail('  ADA@Example.ORG '),'ada@example.org');
  assert.equal(normalizedEmail('not-an-email'),null);
  assert.equal(normalizedEmail(null),null);
});

test('target segments create General and normalized country lists when absent',async()=>{
  const original=globalThis.fetch;
  const env={LISTMONK_URL:process.env.LISTMONK_URL,LISTMONK_API_USER:process.env.LISTMONK_API_USER,LISTMONK_API_TOKEN:process.env.LISTMONK_API_TOKEN};
  process.env.LISTMONK_URL='http://listmonk.test:9000';
  process.env.LISTMONK_API_USER='ci-user';
  process.env.LISTMONK_API_TOKEN='ci-token';
  const calls=[];
  globalThis.fetch=async(url,init={})=>{
    calls.push({url:String(url),method:init.method??'GET',body:init.body?JSON.parse(String(init.body)):null});
    if(init.method==='POST'){
      const id=calls.filter(call=>call.method==='POST').length;
      return new Response(JSON.stringify({data:{id,name:id===1?'General':'United States',type:'private'}}),{status:200});
    }
    return new Response(JSON.stringify({data:{results:[]}}),{status:200});
  };
  try{
    const {targetListIds}=await import('../../src/workers/listmonkSyncCommon.ts');
    assert.deepEqual(await targetListIds('USA'),[1,2]);
    assert.deepEqual(calls.filter(call=>call.method==='POST').map(call=>call.body.name),['General','United States']);
  }finally{
    globalThis.fetch=original;
    for(const [key,value] of Object.entries(env)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
});
