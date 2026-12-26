// Run against the same broker as the host and process trials. Real HTTP only.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {journal} from '../../resurrection/journal.mjs';
import {jobFor} from './jobs.mjs';
import {archive,supervise} from './watch.mjs';

const [run,mode='migration',host='c',topology='cluster']=process.argv.slice(2);
const outcomes={ambiguous:'ambiguous',impossible:'impossible',drift:'drift',
  slow:'accepted',migration:'accepted','migration-replay':'accepted',checkout:'accepted'};
assert(Object.hasOwn(outcomes,mode));
assert(['single','cluster'].includes(topology));
assert(['a','b','c'].includes(host)&&!(host!=='c'&&topology==='single'));
const job=jobFor(run,537,['ambiguous','impossible'].includes(mode)?mode:'pair');
if(topology==='single')job.source=job.destination='worker-0';
if(mode.startsWith('migration')){
  Object.assign(job,{recipe:'migration',offers:[],actions:['scale','exact','truncate'],
    intent:{ref:'price-v2',rows:20000,to:'numeric(12,2)',cents:-170000}});
}

const files=archive(job,{type:'example',mode});
let changed=false;
const row=await supervise(job,files,{host,hook:async({p,log,admin,client,ledger})=>{
  if(changed)return false;
  if(mode==='slow'&&p.event==='vm-running'){
    changed=true;
    log('held',{vm:p.vm.id,ms:52000});
    await wait(52000);
    log('released',{vm:p.vm.id});
  }else if(mode==='drift'&&p.event==='checked'){
    const snapshot=await ledger.read();
    assert.equal(p.rev,snapshot.rev);
    const newer=await journal(job.key).replace(p.rev,{...snapshot.state,version:2,price:job.intent.cents+1});
    log('requote',{prior:p.rev,rev:newer.rev,cents:newer.state.price});
    changed=true;
    log('inject',{victim:'broker',when:p.event,pid:p.broker,epoch:p.epoch});
    client.send({kill:'broker'});
    return true;
  }else if(mode==='migration-replay'&&p.event==='checked'){
    log('inject',{victim:'winner',when:p.event,vm:p.vm.id,epoch:p.epoch});
    log('interrupted',await admin.stop(p.vm));
    changed=true;
  }
  return false;
}});
assert.equal(row.state.result,outcomes[mode]);
assert.equal(changed,['slow','migration-replay','drift'].includes(mode));
console.log(JSON.stringify({run,mode,decision:row.state.result,effects:row.state.order.length}));
