// C holds the HTTP client and the independent transcript. Only the local
// operator can delete A. No cloud credentials exist in this driver.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {jobFor} from './jobs.mjs';
import {archive,supervise,customer} from './watch.mjs';
import {session} from './session.mjs';
import {control} from './control.mjs';

const [run,seed,when='safe',fixture='unique']=process.argv.slice(2);
assert(['safe','committed','ack','source'].includes(when));
const job=jobFor(run,Number(seed),fixture);
const files=archive(job,{type:'host',when});
let held=false,second=false;

async function hold(admin,row,vm){
  const a=await admin.api.node.get(job.source),b=await admin.api.node.get(job.destination);
  assert(a.health==='alive'&&b.health==='alive');
  const origin=await admin.api.machine.get(vm.id);
  assert.equal(origin.phase,when==='source'?'running':'paused');
  assert.equal(origin.on,job.source);
  assert.equal(origin.labels.xr10,job.run);
  if(when!=='source'){
    const point=await admin.point(row.state.point.id);
    assert(point.pinned.on.includes(b.name));
  }
  held=true;
  files.log('hold-for-removal',{host:'a',when,rev:row.rev});
  files.save('barrier',{when,at:Date.now(),rev:row.rev,state:row.state,origin:vm,
    workers:[a,b].map(n=>({name:n.name,at:n.at,health:n.health,build:n.build}))});
}

async function replayAck({ledger,final,save,log}){
  // A's successful HTTP reply was already observed before the deletion.
  // Start a process on B only after A is reported dead, and use the same key.
  const b=session(job,'b',log);
  try{
    assert.equal((await b.next()).event,'listening');
    const request=b.post();
    const p=await b.next();
    assert.equal(p.event,'before-reply');
    assert.equal(p.status,200);
    assert.equal(p.rev,final.rev);
    b.send({seq:p.seq});
    save('ack',await customer(b,await request,job,final));
    assert.deepEqual(await ledger.read(),final);
    log('ack-preserved',{rev:p.rev,host:'b'});
  }finally{await b.close()}
}
await supervise(job,files,{
  host:'a',fallback:'b',
  async hook({p,attempt,admin,ledger,log,client}){
    if(!attempt&&!held&&p.event===when){
      const row=await ledger.read();
      assert.equal(row.rev,p.rev);
      await hold(admin,row,when==='source'?p.vm:row.state.source);
      return true;
    }
    if(held&&p.event==='committed'&&p.host==='b'&&!second){
      second=true;
      log('inject',{victim:'broker',when:'committed',epoch:p.epoch});
      client.send({kill:'broker'});
      return true;
    }
    return false;
  },
  async after(args){
    const {admin,save,final}=args;
    if(when==='ack')await hold(admin,final,final.state.source);
    assert(held);
    const a=await admin.api.node.get(job.source),b=await admin.api.node.get(job.destination);
    if(when==='safe'||when==='committed')await control(args);
    for(let i=0;i<120&&(await admin.api.node.get(job.source)).health!=='dead';i++)await wait(1000);
    const current=await admin.api.node.get(job.source);
    assert.equal(current.health,'dead');
    if(when==='ack'){
      await replayAck(args);
      await control(args);
    }
    save('survivors',{a:a.health,b:b.health,afterControl:current.health});
  }
});
