// Faults occur at a real loopback HTTP boundary. This suite does not start any VMs.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {apply,initial,P,read,cas} from './journal.mjs'
const cases=[]
for(const mode of ['before','after','transfer']){
 for(let i=0;i<10;i++){
  const run='cut-'+randomUUID(),a={run,machine:'mch_source',epoch:1},b={run,machine:'mch_standby',epoch:2}
  const original=await cas(run,'0',initial(run,a.machine))
  assert(original)
  const results=[]
  let drop=true
  const server=createServer(async(req,res)=>{
   try{
    let body='';for await(const part of req)body+=part
    const request=JSON.parse(body)
    if(drop){
     drop=false
     if(mode!=='before')results.push(await apply(a,request))
     if(mode==='transfer')results.push(await apply(a,{op:'promote',target:b.machine}))
     res.destroy();return
    }
    const reply=await apply(mode==='transfer'?b:a,request)
    res.writeHead(reply.status);res.end(JSON.stringify(reply))
   }catch(e){res.writeHead(500);res.end(String(e))}
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const call=()=>fetch('http://127.0.0.1:'+server.address().port,{method:'POST',body:JSON.stringify(P),signal:AbortSignal.timeout(8000)})
  try{
   await assert.rejects(call(),/fetch failed/)
   const replies=await Promise.all(Array.from({length:3},async()=>{const r=await call();assert(r.ok);return r.json()}))
   assert.equal(replies.filter(r=>r.status===201).length,Number(mode==='before'))
   const final=await read(run)
   for(const r of replies)assert.deepEqual(r.receipt,final.value.debits[0])
   assert.equal(final.value.balance,70000);assert.equal(final.value.debits.length,1)
   cases.push({mode,run,original,results,replies,final,connection:'destroyed'})
  }finally{server.close()}
 }
}
writeFileSync(process.argv[2],JSON.stringify(cases)+'\n',{flag:'wx'})
console.log(cases.length,'disconnects, 3 competing retries each, one debit per account')
