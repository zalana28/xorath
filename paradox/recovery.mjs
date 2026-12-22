import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
// A failed linearizable read has no truth value. Never translate an error into "lease expired".
export const transient=e=>e.name==='TimeoutError'||/etcd status (502|503|504)$/.test(e.message)||['ECONNRESET','ECONNREFUSED','UND_ERR_SOCKET','ETIMEDOUT'].includes(e.cause?.code)
export async function retry(label,events,fn,budget=16000){
 const start=performance.now()
 for(let i=0;;i++){
  try{return await fn()}
  catch(e){
   if(!transient(e)||performance.now()-start>=budget)throw e
   events.push({label,i,error:e.message})
   await sleep(Math.min(100*2**i,650))
  }
 }
}
export async function confirmPromotion(first,next,readAccount,readLease,commit,events){
 // After an unknown write result, accept only the precise target state.
 for(let i=0;i<5;i++){
  const found=await retry('promotion read',events,readAccount)
  if(isDeepStrictEqual(found.value,next)&&BigInt(found.rev)>BigInt(first.rev))
   return {revision:found.rev,recovered:true}
  assert.equal(found.rev,first.rev,'The original revision changed')
  assert.deepEqual(found.value,first.value)
  assert.equal((await retry('lease validation',events,readLease)).value,null,'live lease')
  try{
   const reply=await commit()
   if(reply.succeeded)return {revision:reply.header.revision,recovered:false}
  }catch(e){
   if(!transient(e))throw e
   events.push({label:'promotion outcome unknown',i,error:e.message})
  }
 }
 throw Error('Promotion is unresolved')
}
