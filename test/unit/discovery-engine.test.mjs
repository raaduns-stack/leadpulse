import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRootOrigin, renderQueryTemplate, matchesRuleConditions } from '../../src/discovery/engine.ts';

test('website normalization produces root origin and rejects unsafe schemes/credentials',()=>{
  assert.equal(normalizeRootOrigin('https://www.example.com/team?a=1#bio'),'https://www.example.com');
  assert.equal(normalizeRootOrigin('javascript:alert(1)'),null);
  assert.equal(normalizeRootOrigin('https://user:pass@example.com'),null);
  assert.equal(normalizeRootOrigin('http://localhost:3000'),null);
});

test('query templates render tokens and report missing fields without unresolved placeholders',()=>{
  const result=renderQueryTemplate('site:{{website}} {{company}} {{city}} jobs',{
    id:'1',website:'https://example.com',company:'Acme',city:'',firstname:null,
  });
  assert.equal(result.query,'site:https://example.com Acme jobs');
  assert.deepEqual(result.droppedClauses,['city']);
});

test('rule conditions support equality, membership and presence checks',()=>{
  const record={id:'1',country:'za',industry:'software',website:'https://example.com'};
  assert.equal(matchesRuleConditions({country:'za',industry:{in:['software','finance']},website:{exists:true}},record),true);
  assert.equal(matchesRuleConditions({country:'uk'},record),false);
});
