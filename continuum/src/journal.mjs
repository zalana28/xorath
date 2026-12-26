// A single etcd key per immutable rehearsal. Only this record is customer-visible.
// Owner and revision are both checked. A stale process cannot adopt the new
// generation by re-reading, or publish an old snapshot after a quote changes.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {journal} from '../../resurrection/journal.mjs';

export function record(key, adapter=journal(key)){
  const read=adapter.read;
  async function start(intent,request,contract){
    const first=await read();
    if(first.state){
      assert(same(first.state.intent,intent)&&same(first.state.request,request)&&same(first.state.contract,contract),'different request');
      return first;
    }
    return adapter.replace('0',{schema:10,request,intent,contract,epoch:0,phase:'requested',units:1,
      result:null,order:[],completed:[],version:1,price:intent.cents});
  }
  // Takeover always starts from the exact version inspected by the supervisor.
  async function claim(current,host){
    const owner={host,token:randomUUID(),epoch:current.state.epoch+1};
    const acquired=await adapter.replace(current.rev,{...current.state,...owner});
    function verify(row){
      assert(row.state.token===owner.token&&row.state.epoch===owner.epoch,'FENCED');
      return row;
    }
    async function update(row,patch){
      verify(row);
      assert(!Object.keys(owner).some(k=>k in patch),'owner fields are immutable');
      assert(!('request' in patch||'intent' in patch||'contract' in patch),'request is immutable');
      if(row.state.phase==='done')throw Error('already terminal');
      return adapter.replace(row.rev,{...row.state,...patch});
    }
    return {acquired,verify,read:async()=>verify(await read()),update};
  }
  return {read,start,claim};
}

export function effect(s,receipt){
  assert(s.phase==='checked'&&!s.order.length&&s.units===1&&!s.result);
  assert.equal(s.version,1,'stale contract');
  assert.equal(s.price,s.intent.cents,'price changed');
  assert(s.selected?.vm.id===receipt.writer,'unverified writer');
  return {phase:'done',units:0,order:[{...s.intent,id:s.request,writer:receipt.writer}],
    result:'accepted',committedEpoch:s.epoch};
}

export function reply(s,body,created=false){
  if(!s)return [425,{reason:'pending'}];
  if(!same(s.intent,body))return [409,{reason:'conflict'}];
  if(s.phase!=='done')return [425,{reason:'pending'}];
  return s.order.length?[created?201:200,s.order[0]]:[422,{reason:s.result}];
}
