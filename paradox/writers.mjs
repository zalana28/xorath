import assert from 'node:assert/strict'
import {read,cas,waitFor,initial,apply,P,Q,sleep} from './journal.mjs'
import {lab,fork,note,hash} from './fleet.mjs'
import {appendFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
const [role,run,num,dir]=process.argv.slice(2),n=Number(num)
assert(/^[a-z0-9-]{4,48}$/.test(run)&&['a','b'].includes(role)&&[1,8,32,100].includes(n))
const t0=performance.now()
function log(phase,details={}){
 const record={phase,elapsed:Math.round(performance.now()-t0),...details}
 appendFileSync(dir+'/events.jsonl',JSON.stringify(record)+'\n')
 console.log(JSON.stringify(record))
}
async function dropReply(ctx,p){
 let result
 const server=createServer(async(req,res)=>{
  try{
   let body='';for await(const c of req)body+=c
   const msg=JSON.parse(body);assert.deepEqual(msg,P)
   result=await apply(ctx,msg);res.destroy()
  }catch(e){res.writeHead(500);res.end(String(e))}
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 try{
   await assert.rejects(fetch('http://127.0.0.1:'+server.address().port,{method:'POST',body:JSON.stringify(p)}),/fetch failed/)
   assert.equal(result?.status,201)
   return result
 }finally{server.close()}
}
await lab(dir,run,async (x,vm,arm)=>{
 log('armed',{vm:vm.id})
 if(role==='b'){
  assert(await cas(run+'-standby','0',{vm:vm.id}))
  const start=await waitFor(run+'-lost')
  const ledger=await read(run)
  assert.equal(ledger.value.balance,70000)
  const old={machine:ledger.value.owner,run,epoch:1}
  const promoted=await apply(old,{op:'promote',target:vm.id})
  assert.equal(promoted.status,200)
  const ctx={machine:vm.id,run,epoch:2}
  const outbox=(await x.rpc(vm,'survive')).reply
  assert.equal(hash(outbox.marker),arm.commitment)
  const [p,wrong,q]=outbox.requests
  const retry=await apply(ctx,p);assert.equal(retry.reason,'REPLAY')
  const conflict=await apply(ctx,wrong);assert.equal(conflict.status,409)
  const debit=await apply(ctx,q);assert.equal(debit.status,201)
  const final=await read(run)
  const projection=(await x.rpc(vm,'sync',{debits:final.value.debits})).reply
  assert.equal(projection.balance,65000)
  const result={run,vm:vm.id,arm,outbox,start,ledger,promoted,retry,conflict,debit,final,projection}
  log('settled',{balance:projection.balance})
  assert(await cas(run+'-settled','0',result))
  return result
 }
 await waitFor(run+'-standby')
 assert(await cas(run,'0',initial(run,vm.id)))
 const point=await x.capture(vm)
 log('captured',{point:point.id})
 if((await x.c.machine.get(vm)).phase==='hibernated')await x.c.machine.wake(vm,{wait:true,signal:x.signal})
 const source=await x.rpc(vm,'outbox')
 assert.equal(hash(source.reply.marker),arm.commitment)
 const ctx={machine:vm.id,run,epoch:1}
 const posted=await dropReply(ctx,source.reply.requests[0])
 log('connection-lost',{revision:posted.rev})
 await x.c.machine.stop(vm,{force:true});await x.c.machine.until(vm,'stopped',{signal:x.signal})
 assert(await cas(run+'-lost','0',{stopped:vm.id,point:point.id,client:'socket closed without response'}))
 const b=(await waitFor(run+'-settled')).value
 assert.deepEqual(b.retry.receipt,posted.receipt)
 log('standby-active',{vm:b.vm,balance:b.projection.balance})
 const ghosts=[];let active=0,peak=0
 const width=Math.min(6,n)
 for(let i=0;i<n;i+=width){
  const batch=await Promise.allSettled(Array.from({length:Math.min(width,n-i)},async()=>{
    return fork(x,point,arm,{op:'outbox'},async g=>{
    active++;peak=Math.max(peak,active)
    const [p,novel]=g.reply.requests
    assert.deepEqual(p,P);assert.match(novel.id,/^ghost-/)
    // Bind the stale session to its original principal, never to an identity from guest input.
    const repeat=await apply(ctx,p),fresh=await apply(ctx,novel)
    assert.equal(repeat.reason,'STALE_OWNER');assert.equal(fresh.reason,'STALE_OWNER')
    active--;return {...g,repeat,fresh}
    })
  }))
  for(const r of batch){
    if(r.status==='rejected')throw r.reason
    ghosts.push(r.value)
    log('refused',{ordinal:ghosts.length,vm:r.value.vm,id:r.value.reply.requests[1].id,ms:r.value.elapsedMs})
  }
 }
 for(const k of ['vm','disk','network'])assert.equal(new Set(ghosts.map(g=>g[k])).size,n)
 assert.equal(new Set(ghosts.map(g=>g.reply.requests[1].id)).size,n)
 const final=await read(run)
 assert.deepEqual(final.value,b.final.value)
 log('verified',{count:n,balance:final.value.balance})
 return {run,n,width,peakChecks:peak,vm:vm.id,point:point.id,source,arm,posted,b,ghosts,final}
})
