// Only in this disposable lab. Isolate the three etcd peer ports while leaving the control channel intact.
import {execFileSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {sleep,apply,initial,cas,read,P} from './journal.mjs'
const [role,batch]=process.argv.slice(2)
assert(['a','b','c'].includes(role));assert(/^[a-z0-9-]+$/.test(batch))
assert.equal(process.env.PX_PORT,'2379')
assert.equal(process.env.FORKLINE_LAB,'isolated')
assert.match(readFileSync('/proc/'+Number(readFileSync('peer.pid'))+'/cmdline','utf8'),new RegExp('etcd\\x00--name\\x00'+role+'\\x00'))
const rules=['--sport','--dport'].map(arg=>['OUTPUT','-o','eth0','-d','10.0.0.0/8','-p','tcp',arg,'2380','-m','comment','--comment','paradox-'+batch,'-j','DROP'])
const firewall=(op,rule)=>execFileSync('sudo',['-n','iptables','-w','3',op,...rule])
async function recovered(){
 for(let attempt=0;attempt<16;attempt++){
  try{await read(batch+'-ready',1000);return}
  catch(e){if(!/Timeout|timed out|etcd status 5/.test(String(e)))throw e;await sleep(250)}
 }
 throw Error('Quorum unavailable after reconnect')
}
const results=[]
for(let i=0;i<5;i++){
 const run=batch+'-trial-'+i,ctx={run,epoch:1,machine:'mch_A'}
 const gate=batch+'-gate-'+i
 if(role!=='c'){
  assert(await cas(gate+role,'0',{ready:true}))
  const {waitFor}=await import('./journal.mjs')
  const {value:{at}}=await waitFor(gate)
  await sleep(Math.max(0,at-Date.now()))
  const applied=[]
  let start
  try{
    for(const rule of rules){firewall('-I',rule);applied.push(rule)}
    start=Date.now()
    await sleep(18000)
  }finally{
    for(const rule of applied.reverse())firewall('-D',rule)
  }
  const end=Date.now()
  await recovered()
  const info={start,end,run}
  assert(await cas(gate+role+'-end','0',info))
  results.push(info)
 }else{
  const {waitFor}=await import('./journal.mjs')
  await Promise.all(['a','b'].map(n=>waitFor(gate+n)))
  const init=await cas(run,'0',initial(run,ctx.machine));assert(init)
  const at=Date.now()+2000;assert(await cas(gate,'0',{at}));await sleep(Math.max(0,at+1400-Date.now()))
  console.log(run,'checking minority');const start=Date.now(),attempts=[]
  for(let k=0;k<5;k++){
    const time=Date.now()
    const actions=[P,{op:'promote',target:'mch_B'}]
    const attemptsNow=await Promise.allSettled(actions.map(async m=>{
      const before=await read(run,1300)
      return {before,reply:await apply(ctx,m)}
    }))
    for(const [j,trial] of attemptsNow.entries()){
      if(trial.status==='fulfilled')throw Error('Unexpected success during majority loss')
      const error=String(trial.reason)
      assert.match(error,/Timeout|timed out|etcd status 5/)
      attempts.push({time,op:actions[j].op,error})
    }
    await sleep(Math.max(0,3000-(Date.now()-time)))
  }
  const end=Date.now()
  await sleep(2400);await recovered()
  const windows=await Promise.all(['a','b'].map(async n=>(await waitFor(gate+n+'-end')).value))
  assert(windows.every(w=>w.start<=start&&w.end>=end))
  const restored=await read(run)
  assert.equal(restored.rev,init.rev);assert.deepEqual(restored.value,initial(run,ctx.machine))
  const retry=await apply(ctx,P);assert.equal(retry.status,201)
  results.push({run,init,start,end,windows,attempts,restored,retry})
 }
 writeFileSync(batch+'-'+role+'.json',JSON.stringify(results)+'\n')
 console.log(role,run,'rejoined')
}
