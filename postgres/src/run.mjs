import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as eq} from 'node:util';
import {lab,image} from './lab.mjs';
const [run,scale,rep,kind='all']=process.argv.slice(2);
const n=Number(scale),seed=Number(rep);
assert(Number.isInteger(n)&&n>0&&n<=500000&&Number.isInteger(seed)&&seed>0&&seed<10000);
const l=await lab(run),dir='runs/'+run;
mkdirSync('runs',{recursive:true});mkdirSync(dir);
const save=(k,v)=>writeFileSync(dir+'/'+k+'.json',JSON.stringify(v,null,2)+'\n');
const t=()=>Math.round(performance.now()), tick=t();
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const actions=['wait','cancel-worker','cancel-price','cancel-promo','commit-now','rollback-worker','cancel-waiters','cancel-migrations'];
assert(['live','drift','all','smoke','init'].includes(kind));
const preserve=['live','drift'].includes(kind);
actions.push(...actions.splice(0,seed%8));
const sku=1+(seed*151)%n,cents=950+((sku*17+seed*37)%7700),ref='order-'+seed;
const plan={run,n,seed,kind,sku,cents,ref,actions,image,at:new Date().toISOString(),sha256:Object.fromEntries(['xq.sh','lab.mjs','run.mjs'].map(f=>[f,sha(f)]))};
save('plan',plan);
const execute=(m,op,ms=30000)=>l.shell(m,'bash /tmp/xq.sh '+op,ms);
async function start(m){
 await l.install(m);
 return l.shell(m,'for i in {1..8800};do if test -e failed;then tail -20 xq.log; tail -n 6 /var/lib/postgresql/xq/{postgres.log,reindexer.err};exit 2;fi;test ! -f boot.'+m.mode+' || exit 0; sleep .05;done;tail -10 xq.log;exit 1',500000);
}
async function snap(m){
 const s=await execute(m,'snapshot');
 try{
  let [graph,sockets,prepared,hidden,workMs,boot,checkpoint,bytes,exported,imported]=s.split('\n');
  return {graph:JSON.parse(graph),sockets,prepared:JSON.parse(prepared),hidden:JSON.parse(hidden),workMs:+workMs,boot,checkpoint,bytes:+bytes,exported,imported:+imported};
 }catch(e){console.error(s.slice(0,520));throw e}
}
function decode(raw){
 const [prefix,rest]=raw.split('\nSTATE\n');
 const acted=prefix.split('\n').slice(1).map(JSON.parse);
 const [interim,visible,end,features,schema,...transcripts]=rest.split('\n');
 const replies={};let key;
 for(const line of transcripts){
  if(!line)continue;
  if(['shopper','checkout','price_ddl','promo_ddl','reindexer'].includes(line)){key=line;replies[key]=''}
  else replies[key]+=line;
 }
 for(const a of ['shopper','checkout'])if(replies[a]?.startsWith('{'))replies[a]=JSON.parse(replies[a]);
 return {acted,interim:JSON.parse(interim),visible:JSON.parse(visible),end:JSON.parse(end),features:JSON.parse(features),schema:JSON.parse(schema),replies};
}
function eligible(before,v){
 const pid=a=>before.graph.sessions.find(x=>x.app===a).pid;
 const report=v.replies;
 return eq(report.shopper,{pid:pid('shopper'),sku,cents})&&eq(report.checkout,{pid:pid('checkout'),ref,sku,cents})
  &&v.interim.sessions.length===1&&v.interim.sessions[0].pid===pid('reindexer')&&v.visible.count===0
  &&v.end.sessions.length===0&&eq(v.features,before.prepared)&&eq(v.schema,{orders:1,cents,columns:['id','price','listing']});
}
let base,point,origin;
async function evaluate(m,op,from,label,stamp){
 const before=await snap(m);const ready=t();
 save(label+'-before',{m,before,elapsedMs:ready-stamp});
 const raw=await execute(m,'try '+op);
 writeFileSync(dir+'/'+label+'.txt',raw+'\n');
 const outcome=decode(raw);
 const r={m,op,matched:eq(from,before),eligible:eligible(before,outcome),readyMs:ready-stamp,wallMs:t()-stamp,outcome};
 save(label,r);
 console.log(label,op,'same',r.matched,'eligible',r.eligible,'ms',r.wallMs);
 return r;
}
try{
 assert(Object.values(await l.counts()).every(x=>x===0));
 base=await l.getBase();
 origin=await l.open('source',base,null,'origin',n,seed);
 await start(origin);
 const source=await snap(origin);
 save('source',{origin,source,setupMs:t()-tick});
 console.log('prepared',n,source.workMs,'ms',source.graph.sessions.map(x=>[x.app,x.blockers]));
 assert.equal(source.graph.sessions.length,5);assert.equal(source.hidden.count,0);assert.equal(source.prepared.count,n);assert(source.prepared.sum>0);
 const dump=await execute(origin,'dump');
 save('dump',{dump});
 if(kind!=='init'){
  const capturing=t();point=await l.capture(origin);
  const captureMs=t()-capturing;
  const status=preserve?'retained':await l.stop(origin);
  const forkCost=t()-capturing;
  save('point',{id:point.id,of:point.of,ready:point.ready,failed:point.failed,doubtful:point.doubtful,disk:point.disks.boot,captureMs,stopMs:forkCost-captureMs,status});
  console.log('point',point.id,'capture+stop ms',forkCost);
  const jobs=kind==='smoke'?['cancel-migrations']:actions;
  const runBranch=async(op,i)=>{
   const stamp=t(),label='vm'+i;
   const m=await l.open(label,base,point,'resume');
   return evaluate(m,op,source,label,stamp);
  };
  const settled=await Promise.allSettled(jobs.map(runBranch));
  const errs=settled.filter(x=>x.status==='rejected').map(x=>x.reason.stack);
  if(errs.length){save('errors',errs);throw Error(errs.join('\n').slice(0,1300))}
  const branches=settled.map(x=>x.value), candidates=branches.filter(r=>r.matched&&r.eligible);
  const decisionMs=t()-capturing;
  assert.equal(candidates.length,1);
  const chosen=candidates[0];
  const probe=async m=>(await execute(m,'probe')).split('\n').map(JSON.parse);
  const receipt=await probe(chosen.m);
  const totalMs=t()-capturing;
  save('decision',{decisionMs,totalMs,winner:chosen.m.vm,action:chosen.op,receipt});
  console.log('winner',chosen.m.vm,'time',totalMs);
  if(preserve){
    if(kind==='drift'){
      const change=decode(await execute(origin,'try cancel-price'));
      save('change',change);
    }
    const now=JSON.parse(await execute(origin,'inspect'));
    const guard={now,matches:eq(source.graph,now),applied:false};
    if(guard.matches){
      const r=await evaluate(origin,chosen.op,source,'applied',t());
      assert(r.matched&&r.eligible);
      guard.applied=true; guard.probe=await probe(origin);
    }
    save('guard',guard);
    assert.equal(guard.applied,kind==='live');
  }
  for(const b of branches)if(b!==chosen)await l.remove(b.m);
  {
    const stamp=t();
    const target=await l.open('target',base,point,'resume');
    const r=await evaluate(target,chosen.op,source,'target',stamp);
    const receipt=await probe(target);
    save('target-end',{receipt,restoreMs:t()-stamp,includingCaptureAndStopMs:t()-stamp+forkCost});
    assert(r.eligible&&r.matched);
    await l.remove(target);
  }
  for(const mode of ['cold','sql','binary']){
   const stamp=t();
   const m=await l.open(mode,base,point,mode,n,seed);
   await start(m);const stagedMs=t()-stamp;
   const [g,f,c,...wal]=(await execute(m,'restart')).split('\n');
   const disk={m,stagedMs,graph:JSON.parse(g),features:JSON.parse(f),orders:+c,wal};
   save(mode+'-boot',disk);
   if(mode!=='cold'){
    const r=await evaluate(m,chosen.op,source,mode,stamp);
    const receipt=await probe(m);
    save(mode+'-end',{receipt,totalMs:t()-stamp,matchingScore:receipt[1].fingerprint===source.prepared.fingerprint});
    assert(r.eligible&&!r.matched);
   }
   await l.remove(m);
  }
  const validated=JSON.parse(await execute(chosen.m,'oracle',480000));
  save('oracle',validated);assert.deepEqual(validated,{rows:n,bad:0});
  const final=await probe(chosen.m);assert.deepEqual(final,receipt);
  save('retained',{winner:chosen.m.vm,receipt:final});
 }
}catch(e){
 save('failure',{message:e.message.slice(0,1700)});
 if(origin)console.log(await l.shell(origin,'tail -10 xq.log;cd /var/lib/postgresql/xq;tail -n 6 postgres.log;cat *.err || :',5000).catch(()=>''));throw e;
}finally{
 try{save('closed',await l.closeRun())}finally{await l.close()}
}
