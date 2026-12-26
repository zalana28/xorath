// Exercise the shipping selectors and transition code on recorded SQL results.
// Offline only. No cloud SDK and no simulated responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {actor} from '../src/actor.mjs';
import {validate as checkout} from '../src/checkout.mjs';
import {validate as migration} from '../src/migration.mjs';
import {nextStep,publicView} from '../src/steps.mjs';
import {effect,reply} from '../src/journal.mjs';
import {faultDeck} from '../src/plan.mjs';

const dir=new URL('../evidence/records/',import.meta.url);
const load=name=>JSON.parse(readFileSync(new URL(name+'.json',dir),'utf8'));
const cases=readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>load(f.slice(0,-5)));
const viewOf=s=>publicView({...s,phase:'collected'});
const byName=name=>load(name).ledger.state;
const input='xq20261226n000';

test('seed regenerates every recorded job including branch order, slot, delay and cut',()=>{
  const deck=faultDeck();
  assert.equal(deck.length,100);
  assert.notDeepEqual(faultDeck(20261225),deck);
  const indexed=cases.filter(c=>c.plan.type==='fault');
  assert.equal(indexed.length,100);
  for(const {job,plan} of indexed){
    assert.deepEqual({job,plan},deck[plan.index]);
  }
});

test('selectors agree with the captured decisions and never receive private offer bits',()=>{
  for(const {ledger:{state:s}} of cases){
    if(s.result==='source-unavailable')continue;
    const v=viewOf(s);
    assert.deepEqual(Object.keys(v).sort(),['cut','intent','observations','phase']);
    const select=s.contract.recipe==='migration'?migration:checkout;
    assert.deepEqual(nextStep(v,select),{op:'decide',choice:s.choice},s.request);
    const x=structuredClone(v);
    x.observations.reverse();
    const picked=nextStep(x,select).choice;
    assert.equal(picked.reason,s.choice.reason);
    assert.deepEqual(picked.ok,[...s.choice.ok].reverse());
    assert.equal(picked.pick,s.choice.pick===null?null:v.observations.length-1-s.choice.pick);
    assert.deepEqual(publicView(s),{phase:'done'});
  }
});

test('a fresh controller can decide from SQL facts without credentials',async()=>{
  const notifications=[];
  const controller=actor('checkout',checkout,(type,info)=>notifications.push({type,...info}));
  try{
    const s=byName(input);
    const result=await controller.next({...s,phase:'collected'});
    assert.deepEqual(result.step.choice,s.choice);
    assert.deepEqual((await controller.next(s)).step,{op:'finish'});
  }finally{await controller.close()}
  assert.deepEqual(notifications.map(n=>n.type),['controller-start','controller-exit']);
  assert.equal(notifications.at(-1).code,0);
});

test('one sold row with a wrong writer or missing socket fails closed',()=>{
  for(const corrupt of [
    item=>item.ledger.writer='different',
    item=>item.before.sockets.pop(),
    item=>item.ledger.wrong++,
    item=>item.rival.status='sold',
    item=>item.ledger.ranked--,
    item=>item.ledger.orders[0].cents++,
    item=>item.before.db.sessions[0].pid++
  ]){
    const s=byName(input);
    const v=viewOf(s);
    // Break a losing branch. Validating only the proposed winner is insufficient.
    corrupt(v.observations[(s.choice.pick+1)%8]);
    assert.throws(()=>nextStep(v,checkout));
  }
  assert.throws(()=>nextStep({phase:'unrecognized'},checkout));
});

test('only the journal-selected writer may propose a terminal effect',()=>{
  const s=byName(input);
  const before={...s,phase:'checked',units:1,order:[],result:null};
  const patch=effect(before,s.receipt);
  assert.deepEqual(patch.order,s.order);
  assert.throws(()=>effect(s,s.receipt));
  assert.throws(()=>effect({...before,version:2},s.receipt));
  assert.throws(()=>effect({...before,price:before.price+1},s.receipt));
  assert.throws(()=>effect(before,{...s.receipt,writer:'unselected'}));
  assert.equal(reply(before,s.intent)[0],425);
  assert.equal(reply(s,{...s.intent,cents:s.intent.cents+1})[0],409);
  assert.equal(reply(s,{...s.intent,ref:'rival'})[0],409);
  assert.deepEqual(reply(s,s.intent),[200,s.order[0]]);
  assert.deepEqual(reply(s,s.intent,true),[201,s.order[0]]);
});

test('three plausible migrations need a unique exact result, including the uncommitted batch',()=>{
  const s=byName('xmigrate');
  const v=viewOf(s);
  const pick=s.choice.pick;
  const winner=v.observations[pick];
  v.observations[(pick+1)%3]=structuredClone(winner);
  assert.equal(nextStep(v,migration).choice.reason,'ambiguous');
  winner.audit.writer='unrelated';
  assert.throws(()=>nextStep(v,migration));
});

test('uncertain choices never silently succeed and both old and new callers agree',()=>{
  for(const name of ['ximpossible','xambiguous','xdrift','xearly']){
    const s=byName(name);
    assert.equal(s.order.length,0);
    assert.deepEqual(reply(s,s.intent),[422,{reason:s.result}]);
    assert.equal(reply(s,s.intent,true)[0],422);
  }
});
