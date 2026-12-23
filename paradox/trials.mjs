import {mkdirSync,readFileSync} from 'node:fs'
import {randomInt,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {lab,fork,note,hash} from './fleet.mjs'
import {families,decide,select} from './contracts.mjs'
import {service,quote} from './reference.mjs'
const [folder,family]=process.argv.slice(2)
assert(families.includes(family))
const run=folder
const model=JSON.parse(readFileSync('questions.json'))
const frozen=Object.fromEntries(['trials','contracts','repair','reference','guest','questions','fleet','ledger'].map(n=>[n,hash(readFileSync(n+'.mjs'))]))
const unique=(count,lo,hi,omit=[])=>{
 const a=new Set()
 while(a.size<count){const x=randomInt(lo,hi);if(!omit.includes(x))a.add(x)}
 return [...a]
}
const secrets=[0,1,2,3,0,1,2,3]
for(let i=7;i;i--){let j=randomInt(i+1);[secrets[i],secrets[j]]=[secrets[j],secrets[i]]}
secrets.push(randomInt(4),randomInt(4))
const cases=secrets.map((secret,i)=>{
 const policy={family,secret,silent:i>=8}
 const healthy=unique(16,1100,19000).map(x=>[x,quote(policy,x)])
 const plan=decide(family,healthy,model.queries[family].reply)
 const answer=service(policy)(plan.question),selected=select(plan,answer)
 const inputs=[50000,...unique(11,20200,family==='refund'?50000:100001,[50000,plan.question])]
 if(family==='cap')inputs[0]=90000
 const seal=hash(JSON.stringify({id:family+i,plan,answer,selected,frozen}))
 const probes=unique(128,200,family==='refund'?50000:100001,[...healthy.map(r=>r[0]),...inputs,plan.question])
 return {id:family+i,policy,healthy,plan,answer,selected,inputs,seal,probes}
})
await lab(folder,run,async(x,vm,arm)=>{
 note(folder,'frozen',{run,model,frozen,cases})
 const damaged=await x.rpc(vm,'damage',{cases:cases.map(({id,inputs})=>({id,inputs}))})
 assert.equal(damaged.reply.rows,121)
 const point=await x.capture(vm),results=[]
 await x.c.machine.stop(vm,{force:true});await x.c.machine.until(vm,'stopped',{signal:x.signal})
 for(const c of cases){
  const all=await Promise.allSettled([0,1,2,3].map(async slot=>{
    const t=await fork(x,point,arm,{op:'repair',id:c.id,family,slot,probes:c.probes})
    const expected=c.inputs.map((x,i)=>{const y=quote(c.policy,x);return [c.id+'-'+i,x,x-y,y,100000+y]}).sort(([a],[b])=>a<b?-1:1)
    assert.equal(t.reply.protectedRows,109)
    const historical=JSON.stringify(t.reply.rows)===JSON.stringify(expected)
    const future=t.reply.outputs.every((v,i)=>v===quote(c.policy,c.probes[i]))
    return {...t,slot,historical,future}
  }))
  for(const r of all)if(r.status==='rejected')throw r.reason
  const trials=all.map(x=>x.value)
  const valid=trials.filter(t=>t.historical&&t.future).map(t=>t.slot)
  assert.deepEqual(valid,[c.policy.secret])
  if(c.selected!==null)assert(valid.includes(c.selected))
  if(c.policy.silent)assert.equal(c.selected,null)
  const row={id:c.id,trials,valid,selected:c.selected,firstFit:c.plan.fits[0]}
  results.push(row)
  note(folder,c.id,row)
  console.log(c.id,'eligible',valid[0],'decision',c.selected)
 }
 return {run,point:point.id,arm,vm:vm.id,results:results.map(r=>r.id)}
})
