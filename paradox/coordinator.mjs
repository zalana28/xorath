// Writer A drives a real early exit. B needs a missing lease and an unchanged account revision in the same transaction.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {rpc,read,cas,apply,initial,transition,waitFor,key,sleep,P,Q} from './journal.mjs'
const [role,prefix,count]=process.argv.slice(2)
assert.match(prefix,/^[a-z0-9-]+$/)
assert.equal(process.env.PX_PORT,'2379')
const ledger=[]
async function takeover(run,a,b){
 const {rev,value}=await read(run)
 const next=transition(value,a,{op:'promote',target:b.machine}).next
 if(!next)return {won:false,rev,reason:'OWNER_CHANGED'}
 const r=await rpc('kv/txn',{
  compare:[{key:key(run+'-lease'),target:'VERSION',result:'EQUAL',version:'0'},
           {key:key(run),target:'MOD',result:'EQUAL',mod_revision:rev}],
  success:[{request_put:{key:key(run),value:Buffer.from(JSON.stringify(next)).toString('base64')}}],failure:[]})
 return {won:!!r.succeeded,rev:r.header.revision,member:r.header.member_id}
}
async function owner(run,a){
 assert(await cas(run,'0',initial(run,a.machine)))
 const lease=await rpc('lease/grant',{TTL:3})
 await rpc('kv/put',{key:key(run+'-lease'),value:Buffer.from(JSON.stringify(a.machine)).toString('base64'),lease:lease.ID})
 const debit=await apply(a,P)
 assert.equal(debit.reason,'DEBIT')
 assert(await cas(run+'-ack','0',debit))
 let seq=0
 while(true){
  const txn=await rpc('kv/txn',{compare:[{key:key(run+'-lease'),target:'VERSION',result:'GREATER',version:'0'}],success:[{request_put:{key:key(run+'-pulse'),value:Buffer.from(String(seq++)).toString('base64')}}]})
  assert(txn.succeeded)
  const r=await rpc('lease/keepalive',{ID:lease.ID},2500)
  assert(r.result?.TTL>0)
  await sleep(350)
 }
}
const pause=async ms=>{
 const pid=Number(readFileSync('peer.pid','utf8').trim())
 assert(pid>1&&/\.\/etcd\x00--name\x00a\x00/.test(readFileSync('/proc/'+pid+'/cmdline','utf8')))
 process.kill(pid,'SIGSTOP')
 try{await sleep(ms)}finally{process.kill(pid,'SIGCONT')}
}
if(role==='owner'){
 await owner(prefix,{machine:'mch_source',run:prefix,epoch:1})
}else{
 for(let i=0;i<Number(count);i++){
  const run=prefix+'-'+i,a={run,machine:'mch_source',epoch:1},b={run,machine:'mch_next',epoch:2}
  if(role==='a'){
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'owner',run],{stdio:'inherit'})
    const end=once(child,'exit')
    try{
      await waitFor(run+'-ready',undefined,25000)
      child.kill('SIGKILL')
      const stopped=await end
      assert.equal(stopped[1],'SIGKILL')
      const t=Date.now()
      await pause(6300)
      await waitFor(run+'-done',undefined,20000)
      const refused=await apply(a,{...Q,id:'ghost'})
      assert.equal(refused.reason,'STALE_OWNER')
      ledger.push({run,stopped,pausedAt:t,rejoined:Date.now(),refused})
    }finally{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM')}
  }else if(role==='b'){
    const ack=(await waitFor(run+'-ack')).value
    const premature=await takeover(run,a,b);assert(!premature.won)
    await waitFor(run+'-pulse')
    const start=performance.now()
    assert(await cas(run+'-ready','0',{early:premature}))
    await waitFor(run+'-lease',v=>v===null,60000)
    const winners=await Promise.allSettled([takeover(run,a,b),takeover(run,a,{...b,machine:'mch_rival'})])
    const valid=winners.filter(w=>w.status==='fulfilled'&&w.value.won)
    assert.equal(valid.length,1)
    const assigned=await read(run)
    const selected={...b,machine:assigned.value.owner}
    const retry=await apply(selected,P),next=await apply(selected,Q)
    assert.deepEqual(ack.receipt,retry.receipt);assert.equal(next.status,201)
    const final=await read(run),elapsed=Math.round(performance.now()-start)
    assert.equal(final.value.balance,65000);assert(elapsed<60000)
    const entry={run,ack,premature,winner:valid[0].value,attempts:winners.map(w=>w.status==='fulfilled'?w.value:{error:String(w.reason)}),retry,next,final,elapsed}
    assert(await cas(run+'-done','0',entry))
    ledger.push(entry)
  }else throw Error('role')
  console.log(role,run,ledger.at(-1).elapsed||'rejoined')
  writeFileSync(prefix+'-'+role+'.json',JSON.stringify(ledger)+'\n')
 }
}
