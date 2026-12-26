// Replay the actual selector, then change the evidence in memory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decide} from './src/price/rule.mjs';
const path=process.argv[2]??'evidence';
let mutations=0;
for(const id of ['qp1','qp2','qp3','qp4']){
 const load=f=>JSON.parse(readFileSync(path+'/'+id+'/'+f+'.json'));
 const {contract}=load('plan'),{cut}=load('source'),actual=load('decision');
 const results=Array.from({length:8},(_,i)=>load('arm'+i).result);
 const cloned=Array.from({length:8},(_,i)=>load('arm'+i+'-before').before);
 const input={cloned,results,contract,cut};
 assert.deepEqual(decide(input),{pick:actual.pick,ok:actual.ok});
 for(let shift=1;shift<8;shift++){
  const rotate=a=>a.slice(shift).concat(a.slice(0,shift));
  const r=decide({...input,results:rotate(results),cloned:rotate(cloned)});
  assert.equal(r.pick,actual.pick===null?null:(actual.pick+8-shift)%8);
  mutations++;
 }
 if(actual.pick===null)continue;
 const k=actual.pick;
 for(const change of [
   x=>{x.results[k].checkout.cents++},
   x=>{x.results[k].price--},
   x=>{x.results[k].shopper.pid++},
   x=>{x.results[k].orders=2},
   x=>{x.results[k].features.sum++},
   x=>{x.results[k].columns.push('late')},
   x=>{x.cloned[k].graph.sessions[0].started='different'},
   x=>{x.results[(k+1)%8]=structuredClone(x.results[k])}
 ]){
   const copy=structuredClone(input);change(copy);
   assert.equal(decide(copy).pick,null);mutations++;
 }
}
console.log('PASS',mutations,'selector permutations and failure controls across four real price incidents');
