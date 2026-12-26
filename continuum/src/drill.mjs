import {control} from './control.mjs';
import {jobFor} from './jobs.mjs';
import {archive,supervise} from './watch.mjs';
import assert from 'node:assert/strict';
const [run,host='c',...targets]=process.argv.slice(2);
const job=jobFor(run,42,'unique',true);
const files=archive(job,{type:'drill',targets});
let index=0,controller;
await supervise(job,files,{host,after:control,hook:async({p,client,admin,log})=>{
  if(p.event==='controller-start')controller=p.pid;
  if(p.event==='dispatch')controller=p.pid;
  if(index>=targets.length)return false;
  const [victim,when]=targets[index].split(':');
  if(p.event!==when)return false;
  if(victim==='controller')assert(controller,'no controller has been dispatched since previous exit');
  index++;
  log('inject',{victim,when,epoch:p.epoch,pid:victim==='broker'?p.broker:controller,vm:p.vm?.id,seq:p.seq});
  if(victim==='broker'||victim==='controller'){
    client.send({kill:victim,seq:p.seq,pid:controller});
    controller=null;
    return true;
  }
  assert(['branch','winner'].includes(victim));
  log('interrupted',await admin.stop(p.vm));
  return false;
}});
assert.equal(index,targets.length);
