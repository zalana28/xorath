import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {archive,supervise} from './watch.mjs';
import {faultDeck} from './plan.mjs';

export async function trial({job,plan}){
  const files=archive(job,plan);
  let injected=false,controller;
  const {victim,when,op,slot,delay,inside}=plan;
  const final=await supervise(job,files,{hook:async({p,client,admin,log})=>{
    if(p.event==='dispatch')controller=p.pid;
    if(injected||p.event!==when||op&&p.op!==op||slot!==null&&slot!==p.slot)return false;
    injected=true;
    if(inside)client.send({seq:p.seq});
    await wait(delay);
    log('inject',{victim,when,epoch:p.epoch,pid:victim==='broker'?p.broker:controller,vm:p.vm?.id,seq:p.seq});
    if(victim==='controller'||victim==='broker'){
      client.send({kill:victim,pid:controller,seq:inside?null:p.seq});
      return true;
    }
    assert(['branch','winner'].includes(victim));
    const stopped=await admin.stop(p.vm);
    assert.equal(stopped.from,'running');
    log('interrupted',stopped);
    return inside;
  }});
  assert(injected);
  assert.equal(final.state.order.length,1,'valid checkout must finish');
  console.log(JSON.stringify({run:job.run,index:plan.index,victim,when,epoch:final.state.epoch,result:final.state.result}));
}
const [lo,hi,seed='20261226']=process.argv.slice(2).map(Number);
assert(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi>lo&&hi<=100);
for(const p of faultDeck(Number(seed)).slice(lo,hi))await trial(p);
