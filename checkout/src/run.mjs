// A single trusted broker holds the Virtax and etcd handles. Each worker has
// an IPC channel bound to one epoch. All external effects use one etcd key.
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {journal} from './journal.mjs';
import {connectLab} from './guest.mjs';
import {decide} from './decide.mjs';

const [run,index,mode]=process.argv.slice(2);
assert(/^q[a-z0-9]{2,12}$/.test(run) && ['drill','drift','normal','loss'].includes(mode));
const dir='runs/'+run;
mkdirSync(dir);
const save=(name,data)=>writeFileSync(dir+'/'+name+'.json',JSON.stringify(data,null,2)+'\n');
const event=(kind,data={})=>appendFileSync(dir+'/events.jsonl',JSON.stringify({kind,at:Date.now(),...data})+'\n');
const key='xr9-'+randomUUID(), store=journal(key);
const quote={ref:'buyer',sku:41,cents:7606};
const {offers,order}=JSON.parse(readFileSync('deck.json'))[Number(index)];
assert.deepEqual([...order].sort(),[0,1,2,3,4,5,6,7]);
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const sources=['xq.sh','guest.mjs','decide.mjs','controller.mjs','external.mjs','deck.mjs','run.mjs','journal.mjs','lab.mjs'];
save('plan',{key,run,index,mode,order,quote,commitment:hash('deck.json'),
  hashes:Object.fromEntries(sources.map(f=>[f,hash(f)]))});
const lab=await connectLab(run,dir);
const children=new Set();
function child(name,...args){
  const proc=fork('./'+name+'.mjs',args,{env:{PATH:process.env.PATH},stdio:['ignore','inherit','inherit','ipc']});
  children.add(proc);
  proc.once('exit',()=>children.delete(proc));
  return proc;
}
async function update(current,patch,name){
  const record=await store.replace(current.rev,{...current.state,...patch});
  event(name,{rev:record.rev,epoch:record.state.epoch,phase:record.state.phase});
  return record;
}
const server=createServer(async(req,res)=>{
  function reply(status,body){res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body))}
  try{
    if(req.method!=='POST'||req.url!=='/checkout')return reply(404,{});
    let text='';
    for await(const chunk of req){text+=chunk;if(text.length>512)return reply(413,{})}
    const body=JSON.parse(text);
    let current=await store.read();
    if(!current.state){
      assert.deepEqual(body,quote);
      current=await update(current,{intent:body,phase:'requested',epoch:0,version:1,
        units:1,price:body.cents,orders:[]},'request');
      while(current.state.phase!=='done' && !res.destroyed){
        await wait(120);
        current=await store.read();
      }
      return reply(current.state.orders.length?201:422,current.state.orders[0]??{reason:current.state.reason});
    }
    const s=current.state;
    if(s.phase!=='done')return reply(425,{});
    if(body.ref!==s.intent.ref)return reply(409,{reason:'reservation unavailable'});
    if(body.cents!==s.intent.cents||body.sku!==s.intent.sku)return reply(409,{reason:'conflict'});
    reply(s.orders.length?200:422,s.orders[0]??{reason:s.reason});
  }catch{reply(503,{reason:'unavailable'})}
});
let live,cut,branches,winner,pending,partial,initial,baseline;
const fault=mode==='drill',killed=new Set();
const projection=rows=>rows.map(({before,buyer,rival,ledger})=>({before,buyer,rival,ledger}));
const shot=async(label,vm)=>{
  const status=await lab.stop(vm);
  assert.equal(status,'stopped');
  event(label,{vm:vm.vm,status});
};
async function collectStep(current){
  if(current.state.phase==='captured'){
    pending=order.map((mask,i)=>lab.branch(live,cut,mask,'vm'+i,fault && i===0));
    // Attach handlers immediately. Only report success when every arm has evidence.
    const all=Promise.allSettled(pending);
    partial=all;
    const first=await Promise.race(pending);
    return update(current,{phase:'partial',first:first.interrupted??first.m.vm},'partial');
  }
  const settled=await partial;
  branches=settled.map(r=>{if(r.status==='rejected')throw r.reason;return r.value});
  if(fault){
    const dead=branches[0];
    assert.equal(dead.status,'stopped');
    branches[0]=await lab.branch(live,cut,order[0],'retry');
    event('recovered-arm',{from:dead.interrupted,to:branches[0].m.vm,mask:order[0]});
  }
  const results=projection(branches);
  return update(current,{phase:'collected',results},'collected');
}
async function advance(current,msg){
  const s=current.state;
  switch(msg.op){
    case 'inspect': return current;
    case 'capture': {
      assert.equal(s.phase,'requested');
      const prepared=await lab.prepare(offers);
      ({live,cut}=prepared);
      const {source,point}=prepared;
      assert.equal(point.of,source.vm);
      save('source',{source,cut,point});
      return update(current,{phase:'captured',point,cut},'captured');
    }
    case 'collect':
      assert(['captured','partial'].includes(s.phase));
      return collectStep(current);
    case 'select': {
      assert.equal(s.phase,'collected');
      const choice=decide(cut,quote.cents,s.results);
      assert.deepEqual(choice,msg.choice);
      save('choice',choice);
      event('decision',{choice,armVms:branches.map(r=>r.m.vm)});
      if(choice.pick===null)return update(current,{phase:'done',reason:choice.reason},'abstained');
      winner=branches[choice.pick];
      return update(current,{phase:'chosen',pick:choice.pick,vm:winner.m.vm},'chosen');
    }
    case 'check': {
      assert.equal(s.phase,'chosen');
      if(fault){
        await shot('winner-lost',winner.m);
        winner=await lab.branch(live,cut,order[s.pick],'replacement');
        const revised=projection(branches);
        revised[s.pick]=projection([winner])[0];
        assert.equal(decide(cut,quote.cents,revised).pick,s.pick);
        event('winner-replayed',{mask:order[s.pick],vm:winner.m.vm});
      }
      const receipt=await lab.probe(winner.m);
      assert.equal(receipt[0].status,'retry');
      assert.equal(receipt[1].status,'conflict');
      assert.deepEqual(receipt[2],{orders:1,total:7606,units:0});
      save('probe',receipt);
      if(fault){
        const race=await lab.probe(winner.m,'race');
        save('deadlock',{race});
        assert.match(race,/40P01.*\n\[1, 1\]\n\[2, 2\]/);
      }
      return update(current,{phase:'checked',vm:winner.m.vm},'checked');
    }
    case 'commit': {
      assert.equal(s.phase,'checked');
      assert.equal(s.vm,winner.m.vm);
      // No speculative branch can debit inventory. Only this revision-checked
      // transition can admit a writer, consume a unit and expose an order.
      const effect=publication(s);
      if(mode==='drift'){
        const changed=await update(current,{version:2,price:7607},'price-changed');
        const restored=await update(changed,{version:3,price:7606},'price-returned');
        await assert.rejects(store.replace(current.rev,effect),/journal revision changed/);
        event('rejected-stale',{seen:current.rev,actual:restored.rev});
        assert.throws(()=>publication(restored.state),/stale contract/);
        return update(restored,{phase:'done',reason:'drift'},'refused');
      }
      const next=await update(current,effect,'committed');
      await assert.rejects(store.replace(current.rev,effect),/journal revision changed/);
      event('duplicate-blocked',{seen:current.rev});
      if(mode==='loss'||fault){
        await shot('admitted-lost',winner.m);
        assert.throws(()=>publication(next.state),/already final/);
        event('switch-refused',{vm:s.vm});
      }
      return next;
    }
    default: throw Error('invalid operation');
  }
}
function publication(s){
  assert(s.phase==='checked' && !s.writer && !s.orders.length,'already final');
  assert(s.version===1 && s.price===quote.cents && s.units===1,'stale contract');
  assert.deepEqual(s.intent,quote);
  return {...s,phase:'done',writer:s.vm,units:0,orders:[{...s.intent,writer:s.vm}],reason:'sold'};
}
async function drive(){
  const old=child('controller');
  const first=await update(await store.read(),{epoch:1},'owner');
  old.send({epoch:1,old:true});
  for(let epoch=2;epoch<=10;epoch++){
    const acquired=await update(await store.read(),{epoch},'takeover');
    function authorize(sender,msg,current){
      assert(sender===current.state.epoch && msg.epoch===sender,'FENCED');
    }
    if(epoch===2){
      old.send({epoch});
      for(;;){
        const [msg]=await once(old,'message');
        if(msg.complete)break;
        assert.throws(()=>authorize(first.state.epoch,msg,acquired),/FENCED/);
        event('fenced',{op:msg.op,claimed:msg.epoch,bound:1});
        old.send({error:'FENCED'});
      }
    }
    const proc=child('controller');
    const exit=once(proc,'exit');
    proc.send({epoch});
    for(;;){
      const message=await Promise.race([once(proc,'message'),exit.then(()=>{throw Error('unexpected controller exit')})]);
      const msg=message[0],current=await store.read();
      authorize(epoch,msg,current);
      if(msg.op==='finish'){
        assert.equal(current.state.phase,'done');
        proc.send({ok:true});
        assert.equal((await exit)[0],0);
        return;
      }
      const next=await advance(current,msg);
      const phase=next.state.phase;
      if(fault && ['captured','partial','chosen','checked','done'].includes(phase) && !killed.has(phase)){
        killed.add(phase);
        proc.kill('SIGKILL');
        const [code,signal]=await exit;
        assert.equal(signal,'SIGKILL');
        event('killed',{phase,epoch,signal,rev:next.rev});
        break;
      }
      const {point,first,vm,writer,orders,...view}=next.state;
      proc.send(view);
    }
  }
  throw Error('recovery limit');
}
try{
  assert(Object.values(await lab.counts()).every(x=>!x));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const client=child('external',String(server.address().port),dir);
  const finished=once(client,'exit');
  for(let i=0;i<100 && !(await store.read()).state;i++)await wait(50);
  assert.equal((await store.read()).state.phase,'requested');
  await drive();
  assert.equal((await finished)[0],0);
  const final=await store.read();
  save('final',final);
  assert.equal(final.state.phase,'done');
  const result=JSON.parse(readFileSync(dir+'/external.json'));
  assert.deepEqual([result.first.status,result.retry.status,result.conflict.status,result.rival.status],
    final.state.writer?[201,200,409,409]:[422,422,409,409]);
  console.log(run,mode,final.state.reason,killed.size);
}catch(e){
  save('failure',{message:e.message.slice(0,500)});
  throw e;
}finally{
  for(const p of children)if(p.exitCode===null && p.signalCode===null)p.kill('SIGTERM');
  server.closeAllConnections();
  server.close();
  if(partial)await partial;
  save('closed',await lab.close());
}
