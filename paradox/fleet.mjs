import {cluster,scope,withImage} from '../immortal/infra.mjs'
import {readFileSync,mkdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export const hash=x=>createHash('sha256').update(x).digest('hex')
export function note(dir,name,value){writeFileSync(dir+'/'+name+'.json',JSON.stringify(value)+'\n',{flag:'wx',flush:true})}
export async function lab(dir,run,job){
  assert.equal(process.env.FORKLINE_LAB,'isolated')
  mkdirSync(dir)
  await withImage(dir,async base=>{
    const x=await cluster(base,scope(dir+'/session'),{fee:readFileSync('contracts.mjs','utf8'),total:readFileSync('repair.mjs','utf8')})
    try{
      const {vm}=await x.boot()
      const arm=(await x.rpc(vm,'arm',{run})).reply
      const out=await job(x,vm,arm)
      note(dir,'result',out)
    }finally{
      try{await x.clear();unlinkSync(dir+'/session');note(dir,'cleanup',{empty:true})}
      finally{await x.c.close()}
    }
  })
}
export async function fork(x,point,arm,msg,inspect=g=>g){
  const start=performance.now()
  const {vm,disk,network}=await x.open(point)
  try{
    const {events,reply}=await x.rpc(vm,msg.op,{vm:vm.id,...Object.fromEntries(Object.entries(msg).filter(([k])=>k!=='op'))})
    assert.equal(reply.run,arm.run);assert.equal(hash(reply.marker),arm.commitment)
    assert.deepEqual(events.map(e=>e.moment),['before-capture','after-start-from-point'])
    return await inspect({vm:vm.id,disk,network,events,reply,elapsedMs:Math.round(performance.now()-start)})
  }finally{
    await x.c.machine.stop(vm,{force:true})
    await x.c.machine.until(vm,'stopped',{signal:x.signal})
    await x.c.machine.remove(vm,{disks:'all'})
    await x.c.network.remove(network)
  }
}
