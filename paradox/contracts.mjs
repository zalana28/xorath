// Bounded symbolic repair. The evaluator and withheld truth live outside this module.
import assert from 'node:assert/strict'
export const families=['cap','tier','refund']
export function value(family,slot,x){
 assert(Number.isInteger(x)&&x>0&&x<=100000)
 assert(Number.isInteger(slot)&&slot>=0&&slot<4)
 const high=slot>=2,alt=slot%2
 switch(family){
  case 'cap':return Math.min(Math.floor(x/(high?5:10)),alt?8000:5000)
  case 'tier':return Math.floor(x/(high?25:50))+(x>50000||(alt&&x===50000)?500:0)
  case 'refund':return Math.max(0,x-((alt&&x===50000)?0:high?100:50))
  default:throw Error('unknown family')
 }
}
export function decide(family,healthy,reply){
 assert.equal(healthy.length,16)
 const fits=[0,1,2,3].filter(k=>healthy.every(([x,y])=>value(family,k,x)===y))
 assert.equal(fits.length,2)
 const proposal=/^[0-9]{1,6}$/.test(reply.trim())?Number(reply.trim()):null
 const training=new Set(healthy.map(([x])=>x))
 const options=[proposal,50000,95000,49999,50001,80000,100000]
 const admissible=x=>x>0&&x<=(family==='refund'?50000:100000)&&!training.has(x)
 const predictions=x=>fits.map(k=>value(family,k,x))
 const separates=x=>admissible(x)&&new Set(predictions(x)).size===fits.length
 const question=options.find(separates)
 assert(question)
 return {fits,proposal,usedRaw:question===proposal,question,predictions:predictions(question)}
}
export function select(plan,answer){
 if(!Number.isSafeInteger(answer))return null
 const winners=plan.fits.filter((_,i)=>plan.predictions[i]===answer)
 return winners.length===1?winners[0]:null
}
