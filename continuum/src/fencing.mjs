// A remains alive with a write in flight. Only this lab's own test journal
// member is paused. The network and peer authentication stay unchanged.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {jobFor} from './jobs.mjs';
import {archive,customer} from './watch.mjs';
import {session,ssh} from './session.mjs';
import {record} from './journal.mjs';
import {platform} from './platform.mjs';

const exec=promisify(execFile);
const [run,window='after']=process.argv.slice(2);
assert(['before','after'].includes(window));
const job=jobFor(run,2718,window==='before'?'pair':'unique');
const {log,save}=archive(job,{type:'fence',window});
const db=record(job.key);
const admin=await platform(run);
async function peer(n,cmd){
  const host='ubuntu@192.168.72.'+(11+'abc'.indexOf(n));
  const {stdout}=await exec('ssh',[...ssh,host,
    'set -eu; cd lab; test "$(hostname)" = xr-'+n+'; test "$(cat role)" = '+n+
    '; cd journal; test -s peer.crt; systemctl is-active --quiet xr-journal; '+cmd],{timeout:16000});
  return stdout.trim();
}
async function availability(restore){
  const state=restore?'running':'frozen';
  const op=restore?'thaw':'freeze';
  const observed=await peer('a',
    'test "$(systemctl show -p User --value xr-journal)" = ubuntu; '+
    'systemctl show -p ExecStart --value xr-journal |grep -q /home/ubuntu/lab/journal/journal; '+
    'sudo -n systemctl '+op+' xr-journal; systemctl show -p FreezerState --value xr-journal');
  assert.equal(observed,state);
  log(restore?'resumed':'paused',{member:'a',observed,remaining:['b','c']});
  await wait(400);
}
async function status(n){
  const code=await peer(n,`if ./etcdctl --command-timeout=3s get /xorath10/healthcheck --consistency=l >/dev/null 2>read.err; then echo linearizable; else grep -q 'deadline exceeded' read.err && echo timeout || exit 1;fi`);
  log('consensus-read',{node:n,code});
  return code;
}
async function advance(side,until){
  for(;;){
    const p=await side.client.next();
    if(p.event==='listening')side.request=side.client.post();
    if(p.event===until)return p;
    if(p.event==='broker-error'||p.event==='transport-exit')throw Error(p.message??p.stderr);
    if(p.seq)side.client.send({seq:p.seq});
  }
}
const a={client:session(job,'a',log)};
let b,paused=false;
try{
  const old=await advance(a,'precommit');
  const checked=await db.read();
  assert(checked.rev===old.rev&&checked.state.host==='a'&&checked.state.phase==='checked');
  assert.equal(await status('a'),'linearizable');
  paused=true;
  await availability(false);
  await wait(3000);
  assert.equal(await status('a'),'timeout');
  assert.equal(await status('b'),'linearizable');
  assert.equal(await status('c'),'linearizable');
  b={client:session({...job,port:job.port+15000},'b',log)};
  const replacement=await advance(b,window==='after'?'before-reply':'precommit');
  const took=await db.read();
  assert(took.state.host==='b'&&took.state.epoch===old.epoch+1);
  assert.equal(took.state.phase,window==='after'?'done':'checked');
  assert.equal(took.rev,replacement.rev);
  await availability(true);
  paused=false;
  for(let i=0;i<6;i++){
    if(await status('a')==='linearizable')break;
    if(i===5)throw Error('journal member unavailable');
  }
  // This is the original live broker's original command, carrying its old revision.
  a.client.send({seq:old.seq});
  const stale=await advance(a,'broker-error');
  assert.equal(stale.broker,old.broker);
  assert.match(stale.message,/journal revision changed/);
  const rejected=await a.request;
  assert.equal(rejected.status,503);
  const after=await db.read();
  assert.deepEqual(after,took);
  log('old-write-rejected',{oldRev:old.rev,currentRev:took.rev,broker:old.broker,window});
  await a.client.close();
  b.client.send({seq:replacement.seq});
  if(window==='before'){
    const response=await advance(b,'before-reply');
    b.client.send({seq:response.seq});
  }
  const first=await b.request;
  const final=await db.read();
  assert.equal(final.state.order.length,1);
  assert.equal(final.state.committedEpoch,2);
  assert.equal(final.state.host,'b');
  save('ledger',final);
  save('external',await customer(b.client,first,job,final));
  save('fence',{window,old:old.rev,took:took.rev,unchanged:after.rev,final:final.rev,rejected});
  await b.client.close();
  save('closed',await admin.clean());
  log('complete',{rev:final.rev,result:final.state.result});
}catch(e){
  log('failure',{error:e.message});
  throw e;
}finally{
  try{
    if(paused)await availability(true);
  }finally{
    await Promise.allSettled([a.client.close(),b?.client.close()]);
    await admin.close();
  }
}
