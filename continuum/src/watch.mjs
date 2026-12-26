import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {platform} from './platform.mjs';
import {record} from './journal.mjs';
import {session} from './session.mjs';

export function archive(job,plan){
  const dir='runs/'+job.run;
  mkdirSync('runs',{recursive:true,mode:0o700});
  mkdirSync(dir,{mode:0o700});
  const save=(name,value)=>writeFileSync(dir+'/'+name+'.json',JSON.stringify(value)+'\n',{mode:0o600,flush:true});
  const log=(event,info={})=>appendFileSync(dir+'/events.jsonl',
    JSON.stringify({...info,event,at:Date.now()})+'\n',{mode:0o600,flush:true});
  save('plan',{job,plan});
  return {dir,log,save};
}

export async function customer(client,initial,job,final){
  const retry=await client.post();
  const conflict=await client.post({...job.intent,cents:job.intent.cents+1});
  const rival=await client.post({...job.intent,ref:'rival'});
  assert.equal(conflict.status,409);
  assert.equal(rival.status,409);
  if(final.state.order.length){
    assert([200,201].includes(initial.status));
    assert.equal(retry.status,200);
    assert.deepEqual(initial.body,final.state.order[0]);
    assert.deepEqual(retry.body,initial.body);
  }else{
    assert.equal(initial.status,422);
    assert.equal(retry.status,422);
  }
  return {initial,retry,conflict,rival};
}

export async function supervise(job,files,{host='c',fallback=host,hook=async()=>false,after=async()=>{}}={}){
  const {log,save}=files;
  const admin=await platform(job.run);
  const ledger=record(job.key);
  let client;
  try{
    const existing=await ledger.read();
    if(existing.state)log('supervisor-resume',{rev:existing.rev,phase:existing.state.phase});
    for(let attempt=0;attempt<8;attempt++){
      const node=attempt?fallback:host;
      log('launch',{attempt,node});
      client=session(job,node,log);
      let request;
      for(;;){
        const p=await client.next();
        if(p.event==='listening'){
          request=client.post();
        }else if(p.event==='transport-exit'){
          if(request)await request;
          log('restart',{attempt,node});
          break;
        }else if(p.event==='broker-error'){
          throw Error(p.message);
        }else if(p.seq){
          const handled=await hook({p,client,attempt,admin,ledger,...files});
          if(!handled)client.send({seq:p.seq});
          if(p.event==='before-reply'&&!handled){
            const first=await request;
            if(!first.status){await client.close();break}
            const final=await ledger.read();
            assert.equal(final.state.phase,'done');
            save('ledger',final);
            save('external',await customer(client,first,job,final));
            await client.close();
            try{await after({admin,ledger,final,...files})}
            finally{save('closed',await admin.clean())}
            log('complete',{rev:final.rev,result:final.state.result,attempts:attempt+1});
            return final;
          }
        }
      }
      await wait(250);
    }
    throw Error('recovery budget exhausted');
  }catch(e){
    log('failure',{error:e.message});
    throw e;
  }finally{
    try{if(client)await client.close()}finally{await admin.close()}
  }
}
