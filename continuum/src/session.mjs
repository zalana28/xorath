import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const addresses={a:'192.168.72.11',b:'192.168.72.12'};
export const ssh=['-T','-o','BatchMode=yes','-o','ConnectTimeout=8','-o','ExitOnForwardFailure=yes',
                  '-o','ServerAliveInterval=2','-o','ServerAliveCountMax=3'];

export function session(job,host,log){
  assert(['a','b','c'].includes(host)&&Number.isInteger(job.port));
  const payload=Buffer.from(JSON.stringify([job,host])).toString('base64');
  const bridge='continuum/src/bridge.mjs';
  const forward='127.0.0.1:'+job.port+':127.0.0.1:'+job.port;
  const proc=host==='c'?spawn(process.execPath,[bridge,payload]):
    spawn('ssh',[...ssh,'-L',forward,'ubuntu@'+addresses[host],
      'cd lab && source ./env && cd xr && exec node '+bridge+' '+payload]);
  const lines=createInterface({input:proc.stdout});
  const exit=once(proc,'close');
  const queue=[],pending=[];
  let gone=false,stderr='';
  const send=p=>{if(!gone)proc.stdin.write(JSON.stringify(p)+'\n')};
  function receive(p){
    log(p.event,{...p,host});
    if(pending.length)pending.shift()(p);else queue.push(p);
  }
  proc.stdin.on('error',err=>{if(err.code!=='EPIPE')throw err});
  proc.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-2000)});
  lines.on('line',line=>receive(JSON.parse(line)));
  exit.then(([code,signal])=>{
    gone=true;
    receive({event:'transport-exit',code,signal,stderr});
  });
  function next(ms=330000){
    if(queue.length)return Promise.resolve(queue.shift());
    if(gone)throw Error('bridge closed: '+stderr);
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('no progress from '+host)),ms);
      pending.push(msg=>{clearTimeout(timer);resolve(msg)});
    });
  }
  async function post(body=job.intent){
    const started=Date.now();
    try{
      const res=await fetch('http://127.0.0.1:'+job.port+'/checkout',{
        method:'POST',headers:{'content-type':'application/json','idempotency-key':job.run,connection:'close'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(520000)
      });
      const reply={host,started,status:res.status,body:await res.json()};
      log('http',reply);
      return reply;
    }catch(e){
      const lost={host,started,status:0,reason:e.cause?.code??e.name};
      log('http',lost);
      return lost;
    }
  }
  async function close(){
    if(!gone)send({close:true});
    const timeout=AbortSignal.timeout(6000);
    try{
      await Promise.race([exit,once(timeout,'abort').then(()=>{throw Error('bridge failed to stop')})]);
    }catch(e){
      if(!gone)proc.kill('SIGTERM');
      throw e;
    }
  }
  return {send,next,post,close,exit};
}
