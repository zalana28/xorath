// Independent integer reference for the trusted quote service and the judge.
import assert from 'node:assert/strict'
export function quote({family,secret},x){
 const b=BigInt(x)
 assert(secret>=0&&secret<4)
 if(family==='cap')return Math.min(Number(b*BigInt([10,10,20,20][secret])/100n),[5000,8000,5000,8000][secret])
 if(family==='tier')return Number(b*BigInt([2,2,4,4][secret])/100n)+(x>=[50001,50000,50001,50000][secret]?500:0)
 assert.equal(family,'refund')
 if((secret===1||secret===3)&&x===50000)return x
 return Math.max(0,x-[50,50,100,100][secret])
}
export function service(policy){
 let used=false
 return x=>{
  assert(!used,'only one quote allowed');used=true
  return policy.silent?null:quote(policy,x)
 }
}
