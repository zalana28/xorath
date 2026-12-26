// One synthetic reservation. A fresh process can resume from only the job and etcd.
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {record,reply} from './journal.mjs';
import {recover} from './engine.mjs';
import {platform} from './platform.mjs';
import {isDeepStrictEqual as same} from 'node:util';

const [job,host]=JSON.parse(Buffer.from(process.argv[2],'base64'));
const store=record(job.key);
const contract={recipe:job.recipe,offers:job.offers,actions:job.actions,source:job.source,destination:job.destination};
const lab=await platform(job.run);
let serial=0;
const waiting=new Map();
const send=packet=>process.send?.({time:Date.now(),broker:process.pid,host,...packet});
const notify=(event,fields)=>send({event,...fields});
const observe=(event,fields)=>new Promise(resolve=>{
  const seq=++serial;
  if(!process.send)return resolve();
  waiting.set(seq,resolve);
  send({event,seq,...fields});
});
let active,shutting=false;
const server=createServer(async(req,res)=>{
  const answer=([status,body])=>{
    if(res.destroyed)return;
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify(body));
  };
  try{
    if(req.method!=='POST'||req.url!=='/checkout')return answer([404,{}]);
    if(req.headers['idempotency-key']!==job.run)return answer([409,{reason:'request ID mismatch'}]);
    let buf='';
    for await(const part of req){
      buf+=part;
      if(buf.length>512)return answer([413,{}]);
    }
    let intent;
    try{intent=JSON.parse(buf)}catch{return answer([400,{}])}
    if(!same(intent,job.intent))return answer([409,{reason:'conflict'}]);
    const first=!active;
    if(first){
      active=(async()=>{
        const current=await store.read();
        const prior=current.state?current:await store.start(intent,job.run,contract);
        assert(same(prior.state.intent,intent)&&prior.state.request===job.run&&same(prior.state.contract,contract));
        if(prior.state.phase!=='done'){
          await recover({job,store,prior,host,lab,observe,notify});
        }
        return !current.state;
      })();
    }
    const fresh=await active;
    const final=await store.read();
    const response=reply(final.state,intent,first&&fresh);
    if(first)await observe('before-reply',{rev:final.rev,status:response[0]});
    answer(response);
  }catch(e){
    notify('broker-error',{message:e.message,stack:e.stack?.split('\n').slice(0,5)});
    answer([503,{reason:'unavailable'}]);
  }
});
async function shutdown(){
  if(shutting)return;
  shutting=true;
  server.closeAllConnections();
  server.close();
  await lab.close();
  if(process.connected)process.disconnect();
}
process.on('message',msg=>{
  if(msg.close){void shutdown();return}
  const fn=waiting.get(msg.seq);
  if(fn){waiting.delete(msg.seq);fn()}
});
process.on('disconnect',()=>{if(!shutting)process.exit(2)});
server.listen(job.port,'127.0.0.1');
await once(server,'listening');
notify('listening',{port:server.address().port});
