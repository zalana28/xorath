import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function random(seed){
  let n=seed>>>0;
  return limit=>{
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    return Math.floor(n*limit/4294967296);
  };
}
export const offers={
  unique:[12,25,7],ambiguous:[25,25,7],impossible:[12,12,7],
  pair:[12,13,7],triple:[12,6,7],coupon:[18,12,7]
};
export function jobFor(run,seed,fixture='unique',cross=true,port){
  assert(/^x[a-z0-9]{3,18}$/.test(run));
  assert(Object.hasOwn(offers,fixture));
  const rng=random(seed);
  const actions=Array.from({length:8},(_,i)=>i);
  for(let i=7;i>0;i--){
    const j=rng(i+1);
    [actions[i],actions[j]]=[actions[j],actions[i]];
  }
  port??=16000+createHash('sha256').update(run).digest().readUInt16BE()%10000;
  return {run,seed,port,recipe:'checkout',fixture,offers:offers[fixture],actions,
    key:'xr9-'+createHash('sha256').update('xorath10/'+run).digest('hex').slice(0,36),
    source:cross?'worker-a':'worker-b',destination:'worker-b',
    intent:{sku:41,cents:7606,ref:'buyer'}};
}
