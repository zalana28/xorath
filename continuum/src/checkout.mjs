// Recipe hooks. The selector sees SQL rows only, never a label or private offer.
import assert from 'node:assert/strict';
import {decide} from '../../checkout/src/decide.mjs';
import {source,snapshot} from './cut.mjs';
const attempt=async(ctx,vm,mask)=>{
  assert(Number.isInteger(mask)&&mask>=0&&mask<8);
  const [buyer,rival,ledger]=(await ctx.shell(vm,'bash /tmp/xq.sh try '+mask)).split('\n').map(JSON.parse);
  return {buyer,rival,ledger};
};
export async function prepare(ctx,epoch,job){
  return source(ctx,epoch,job.source,job.offers);
}
export async function branch(ctx,vm,cut,action,ready){
  const before=await snapshot(ctx,vm);
  assert.deepEqual(before,cut,'different SQL cut');
  await ready();
  return {before,...await attempt(ctx,vm,action)};
}
export function validate(cut,intent,observations){
  assert.equal(intent.sku,41);
  assert.equal(intent.ref,'buyer');
  assert.equal(observations.length,8);
  const people=Object.fromEntries(cut.db.sessions.map(s=>[s.name,s]));
  for(const {buyer,rival,ledger:l} of observations){
    assert.equal(buyer.pid,people.buyer.pid);
    assert.equal(buyer.status,'sold');
    assert.equal(buyer.ref,intent.ref);
    assert(Number.isInteger(buyer.cents)&&buyer.cents>=7601&&buyer.cents<=7631);
    assert.deepEqual(rival,{pid:people.rival.pid,ref:'rival',cents:null,status:'sold-out'});
    assert.deepEqual(l.orders,[{ref:intent.ref,sku:intent.sku,cents:buyer.cents}]);
    assert.equal(l.units,0);
    assert.equal(l.price,buyer.cents);
    assert([0,1].includes(l.coupons));
    assert.equal(l.wrong,0);
    assert.equal(l.ranked,20000);
    assert.equal(l.writers,1);
    assert.equal(l.writer,people.worker.xid);
  }
  return decide(cut,intent.cents,observations);
}
// Returns a proposal only. The engine fences and publishes the effect.
export async function publish(ctx,vm,intent){
  const [retry,conflict,ledger]=(await ctx.shell(vm,'bash /tmp/xq.sh probe')).split('\n').map(JSON.parse);
  assert.equal(retry.ref,intent.ref);
  assert.equal(retry.cents,intent.cents);
  assert.equal(retry.status,'retry');
  assert.equal(conflict.status,'conflict');
  assert.equal(conflict.ref,intent.ref);
  assert.equal(conflict.cents,intent.cents);
  assert.deepEqual(ledger,{orders:1,total:intent.cents,units:0});
  return {writer:vm.id,retry,conflict,ledger};
}
