// Disposable lab only. Nothing in this program calls the provider or removes an outer machine.
import assert from 'node:assert/strict'
import {retry as attempt,confirmPromotion} from './recovery.mjs'
import {lab,note,hash} from './fleet.mjs'
import {initial,apply,read,cas,waitFor,transition,rpc,key,sleep} from './journal.mjs'
const [role,run]=process.argv.slice(2)
assert(['a','b'].includes(role)&&/^loss-[a-z0-9]+$/.test(run))
const dir=run+'-'+role
const liveKey=key(run+'-live')
const val=x=>Buffer.from(JSON.stringify(x)).toString('base64')
await lab(dir,run,async(x,vm,arm)=>{
 if(role==='a'){
  const peer=await waitFor(run+'-watch',undefined,150000)
  const ctx={run,machine:vm.id,epoch:1}
  assert(await cas(run,'0',initial(run,vm.id)))
  const source=(await x.rpc(vm,'outbox')).reply
  assert.equal(hash(source.marker),arm.commitment)
  const posted=await apply(ctx,source.requests[0])
  assert.equal(posted.status,201)
  const lease=await rpc('lease/grant',{TTL:5})
  await rpc('kv/put',{key:liveKey,value:val(ctx),lease:lease.ID})
  const receipt={arm,source,ctx,posted,peer}
  note(dir,'original',receipt)
  assert(await cas(run+'-source','0',receipt))
  console.log('A committed P, holding five-second lease',posted.rev)
  for(let i=0;i<200;i++){
    const ack=await rpc('lease/keepalive',{ID:lease.ID})
    assert(+ack.result.TTL>0)
    await rpc('kv/put',{key:key(run+'-pulse'),value:val(i+1)})
    await sleep(1000)
  }
  throw Error('Host-loss window ended without fault')
 }
 assert(await cas(run+'-watch','0',{vm:vm.id}))
 const original=(await waitFor(run+'-source',undefined,150000)).value
 const ctx=original.ctx
 const first=await read(run)
 assert.equal(first.rev,original.posted.rev)
 const change=transition(first.value,ctx,{op:'promote',target:vm.id})
 const promote=()=>rpc('kv/txn',{compare:[{key:liveKey,target:'VERSION',result:'EQUAL',version:'0'},{key:key(run),target:'MOD',result:'EQUAL',mod_revision:first.rev}],success:[{request_put:{key:key(run),value:val(change.next)}}]})
 await waitFor(run+'-pulse',n=>n>=2)
 const premature=await promote();assert(!premature.succeeded)
 console.log('B caught up. Early promotion refused.')
 const start=performance.now(),events=[],interruptions=[]
 let last=0,elapsed=0
 for(;;){
  assert(performance.now()-start<185000)
  const pulse=await attempt('pulse',interruptions,()=>read(run+'-pulse'))
  if(pulse.value!==last){
    last=pulse.value;elapsed=Math.round(performance.now()-start)
    events.push([last,elapsed,pulse.rev])
  }
  if((await attempt('lease',interruptions,()=>read(run+'-live'))).value===null)break
  await sleep(200)
 }
 const expired=Math.round(performance.now()-start)
 const promoted=await confirmPromotion(first,change.next,()=>read(run),()=>read(run+'-live'),promote,interruptions)
 const fresh={run,machine:vm.id,epoch:2}
 const out=(await x.rpc(vm,'survive')).reply
 const retry=await attempt('P',interruptions,()=>apply(fresh,out.requests[0]));assert.deepEqual(retry.receipt,original.posted.receipt)
 const debit=await attempt('Q',interruptions,()=>apply(fresh,out.requests[2]));assert([201,200].includes(debit.status))
 const final=await attempt('final read',interruptions,()=>read(run))
 assert.deepEqual(final.value.debits,[original.posted.receipt,debit.receipt])
 assert.equal(debit.receipt.writer,vm.id)
 assert.equal(debit.receipt.amount,5000)
 assert.equal(debit.receipt.epoch,2)
 const projection=(await x.rpc(vm,'sync',{debits:final.value.debits})).reply
 assert.equal(projection.balance,65000)
 const settled=Math.round(performance.now()-start)
 const proof={run,arm,vm:vm.id,original,first,premature:!!premature.succeeded,events,expired,promoted:promoted.revision,reconciledPromotion:promoted.recovered,interruptions,out,retry,debit,projection,final,settled,fromLastPulseMs:settled-elapsed}
 console.log('B verified',proof.fromLastPulseMs,'ms since last observed pulse')
 assert(await cas(run+'-verified','0',proof))
 return proof
})
