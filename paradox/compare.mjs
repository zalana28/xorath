// Re-run the original v7 learner on the exact observations available to v8.
// Give it all four relevant divisors, including the correct base rate for cap/tier.
import {learn} from '../last-writer/learn.mjs'
import {digest} from '../immortal/policy.mjs'
import {readFileSync} from 'node:fs'
import {quote} from './reference.mjs'
import assert from 'node:assert/strict'
const base=process.argv[2] || 'evidence/b'
const sets=[5,10,25,50].map(u=>['Math.floor(amount / '+u+')','amount - fee'])
const results=[]
for(const family of ['cap','tier','refund']){
 const {cases}=JSON.parse(readFileSync(base+'/study-'+family+'/frozen.json'))
 for(const c of cases){
  const examples=c.healthy.map(([x,y],i)=>[i+1,x,0,y,x-y])
  const manifest=examples.map(row=>({id:row[0],hash:digest(row),legacy:false}))
  const out={id:c.id,silent:c.policy.silent}
  let result
  try{result=learn(sets,examples,manifest)}
  catch(error){
   if(!error.message.startsWith('Ambiguous or unsupported repair'))throw error
   results.push({...out,status:'abstained'})
   continue
  }
  const fee=result.plan.code.fee
  const match=fee.match(/return Math\.(floor|round|ceil)\(amount \/ (\d+)\);/)
  assert(match)
  const good=x=>Math[match[1]](x/Number(match[2]))===quote(c.policy,x)
  results.push({...out,fee,status:c.inputs.every(good)&&c.probes.every(good)?'correct':'incorrect',history:c.inputs.filter(good).length,probes:c.probes.filter(good).length})
 }
}
console.log(JSON.stringify({sets,results},null,2))
