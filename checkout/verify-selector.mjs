import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {decide} from './src/decide.mjs';
const read=(run,k)=>JSON.parse(readFileSync(new URL('./evidence/'+run+'/'+k+'.json',import.meta.url)));
let tested=0;
for(const name of [...Array.from({length:8},(_,i)=>'qprod'+(i+1)),'qcpu1','qcpu2','qcpu3']){
  const {cut,results,intent}=read(name,'final').state;
  const choice=read(name,'choice');
  const choose=rows=>decide(cut,intent.cents,rows);
  assert.deepEqual(choose(results),choice);
  // Counterfactual proposals use unmodified guest outcomes. No new VM runs.
  for(let quote=7600;quote<=7632;quote++){
    const candidates=results.flatMap((r,i)=>r.buyer.cents===quote?[i]:[]);
    const actual=decide(cut,quote,results);
    assert.equal(actual.pick,candidates.length===1?candidates[0]:null);
    assert.equal(actual.reason,candidates.length===1?'unique':candidates.length?'ambiguous':'impossible');
    tested++;
  }
  for(let i=1;i<=7;i++){
    const pick=choice.pick===null?null:(choice.pick+8-i)%8;
    assert.equal(choose([...results.slice(i),...results.slice(0,i)]).pick,pick);
    tested++;
  }
  assert.throws(()=>decide(cut,intent,results),/incomplete trial/);
  assert.throws(()=>choose(results.slice(1)),/incomplete trial/);
  const wrong=structuredClone(results);
  wrong[0].before.sockets[0]='new connection';
  assert.throws(()=>choose(wrong),/unverified branch/);
  tested+=3;
  if(choice.pick===null)continue;
  for(const mutate of [
    v=>v.buyer.cents++,v=>v.buyer.ref='different',v=>v.rival.status='sold',
    v=>v.buyer.pid++,v=>v.rival.pid++,v=>v.ledger.ranked--,
    v=>v.ledger.price++,v=>v.ledger.units=1,v=>v.ledger.coupons=2,
    v=>v.ledger.orders.push({...v.ledger.orders[0]}),v=>v.ledger.orders[0].sku++,
    v=>v.ledger.wrong++,v=>v.ledger.writer='wrong',v=>v.ledger.writers++
  ]){
    const x=structuredClone(results);
    mutate(x[choice.pick]);
    assert.equal(choose(x).reason,'impossible');
    tested++;
  }
  const duplicate=structuredClone(results);
  duplicate[(choice.pick+1)%8]=structuredClone(results[choice.pick]);
  assert.equal(choose(duplicate).reason,'ambiguous');
  tested++;
}
console.log('PASS',tested,'selector quote changes, rotations, incomplete results, conflicting writes and receipt mutations');
