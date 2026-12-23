// Small, synthetic accounts only. Every successful mutation replaces one record at a known etcd revision.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
export {sleep}
const enc = text => Buffer.from(text).toString('base64')
const port = Number(process.env.PX_PORT || 12379)
export async function rpc(method, body, timeout=4000) {
  assert([12379,2379].includes(port))
  const response = await fetch('http://127.0.0.1:'+port+'/v3/'+method,{
    method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'},signal:AbortSignal.timeout(timeout)
  })
  if(!response.ok) throw Error('etcd status '+response.status)
  const r=await response.json()
  if(r.error)throw Error(r.error)
  return r
}
export function key(id) {
  assert(/^[A-Za-z0-9_-]{1,110}$/.test(id))
  return enc('/paradox8/'+id)
}
export async function read(id,timeout) {
  const r=await rpc('kv/range',{key:key(id),serializable:false},timeout)
  const k=r.kvs?.[0]
  return {rev:k?.mod_revision||'0',value:k?JSON.parse(Buffer.from(k.value,'base64')):null,member:r.header.member_id}
}
export async function cas(id,rev,value,timeout){
  const k=key(id)
  const r=await rpc('kv/txn',{compare:[{key:k,target:'MOD',result:'EQUAL',mod_revision:String(rev)}],
    success:[{request_put:{key:k,value:enc(JSON.stringify(value))}}],failure:[]},timeout)
  return r.succeeded?{rev:r.header.revision,member:r.header.member_id}:null
}
export function initial(id,owner){
  assert.match(owner,/^mch_[\w-]+$/)
  return {id,owner,epoch:1,balance:100000,debits:[],owners:[owner]}
}
export function transition(state,ctx,m){
  assert.equal(state.id,ctx.run)
  assert(Number.isSafeInteger(ctx.epoch)&&typeof ctx.machine==='string')
  if(ctx.epoch!==state.epoch||ctx.machine!==state.owner)return {status:403,reason:'STALE_OWNER'}
  if(m.op==='promote'){
    assert.match(m.target,/^mch_[\w-]+$/)
    assert(!state.owners.includes(m.target))
    return {status:200,reason:'PROMOTED',next:{...state,owner:m.target,epoch:state.epoch+1,owners:[...state.owners,m.target]}}
  }
  assert.equal(m.op,'pay')
  assert.match(m.id,/^[A-Za-z0-9-]{1,80}$/)
  assert(Number.isSafeInteger(m.amount)&&m.amount>0)
  const prior=state.debits.find(d=>d.id===m.id)
  if(prior) return prior.amount===m.amount?{status:200,reason:'REPLAY',receipt:prior}:{status:409,reason:'CONFLICT'}
  if(state.balance<m.amount)return {status:422,reason:'INSUFFICIENT'}
  const receipt={id:m.id,amount:m.amount,seq:state.debits.length+1,epoch:state.epoch,writer:state.owner,balance:state.balance-m.amount}
  return {status:201,reason:'DEBIT',receipt,next:{...state,balance:receipt.balance,debits:[...state.debits,receipt]}}
}
export async function apply(ctx,m) {
  for(let retry=0;retry<15;retry++){
    const {value,rev,member}=await read(ctx.run)
    assert(value,'unknown account')
    const {next,...result}=transition(value,ctx,m)
    if(!next)return {...result,rev,member,retry}
    const ok=await cas(ctx.run,rev,next)
    if(ok)return {...result,...ok,retry}
  }
  throw Error('Contention budget exceeded')
}
export async function waitFor(id,pred=x=>x,ms=90000){
  const start=performance.now()
  while(performance.now()-start<ms){
    const r=await read(id)
    if(pred(r.value))return r
    await sleep(140)
  }
  throw Error('Timed out '+id)
}
export const P={op:'pay',id:'P',amount:30000},Q={op:'pay',id:'Q',amount:5000}
