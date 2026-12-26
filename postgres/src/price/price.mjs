import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as eq} from 'node:util';
import {lab,image} from '../lab.mjs';
import {decide} from './rule.mjs';
const runs={qp1:[-25,-1],qp2:[-1,-25],qp3:[-20,-5],qp4:[-24,-2]};
const run=process.argv[2];
assert(Object.keys(runs).includes(run));
const [a,b]=runs[run];
const seed=41,n=20000,dir='../runs/'+run;
mkdirSync(dir);
const l=await lab(run);
const save=(k,v)=>writeFileSync(dir+'/'+k+'.json',JSON.stringify(v,null,2)+'\n');
const t=()=>Math.round(performance.now()), tick=t();
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const actions=['neither','a','b','both'].flatMap(c=>['commit','rollback'].map(tx=>c+'-'+tx));
const rotation=Number(run.slice(-1)); actions.push(...actions.splice(0,rotation));
const sku=1+(seed*151)%n,baseCents=950+((sku*17+seed*37)%7700);
const contract={sku,cents:baseCents-25,ref:'order-'+seed};
const files=['../lab.mjs','xq.sh','rule.mjs','price.mjs'];
save('plan',{run,n,seed,contract,baseCents,actions,image,fixture:[a,b],at:new Date().toISOString(),sha256:Object.fromEntries(files.map(f=>[f,sha(f)]))});
const execute=(m,op,ms=90000)=>l.shell(m,'bash /tmp/xq.sh '+op,ms);
async function start(m){
 await l.install(m);
 return l.shell(m,'for i in {1..8800};do if test -e failed;then tail -20 xq.log; tail -n 6 /var/lib/postgresql/xq/{postgres.log,reindexer.err};exit 2;fi;test ! -f boot.'+m.mode+' || exit 0; sleep .05;done;tail -10 xq.log;exit 1',500000);
}
async function snap(m){
 const s=await execute(m,'snapshot');
 try{
  let [graph,sockets,prepared,hidden,workMs,boot,checkpoint,bytes,exported,imported,stagedVisible]=s.split('\n');
  return {graph:JSON.parse(graph),sockets,prepared:JSON.parse(prepared),hidden:JSON.parse(hidden),workMs:+workMs,boot,checkpoint,bytes:+bytes,exported,imported:+imported,stagedVisible:+stagedVisible};
 }catch(e){console.error(s.slice(0,520));throw e}
}
function decode(raw){
 const [prefix,rest]=raw.split('\nSTATE\n');
 const acted=prefix.split('\n').slice(1).map(JSON.parse);
 const [interim,visible,end,features,schema,...transcripts]=rest.split('\n');
 const replies={};let key;
 for(const line of transcripts){
  if(!line)continue;
  if(['shopper','checkout','feed_a','feed_b','reindexer'].includes(line)){key=line;replies[key]=''}
  else replies[key]+=line;
 }
 for(const a of ['shopper','checkout'])if(replies[a]?.startsWith('{'))replies[a]=JSON.parse(replies[a]);
 return {acted,interim:JSON.parse(interim),visible:JSON.parse(visible),end:JSON.parse(end),features:JSON.parse(features),schema:JSON.parse(schema),replies};
}
try{
 assert(Object.values(await l.counts()).every(x=>x===0));
 const base=await l.getBase();
 const source=await l.open('origin',base,null,'origin',n,seed);
 await l.shell(source,`printf '%s %s\\n' '${a}' '${b}' > /tmp/inputs`);
 await start(source);
 const cut=await snap(source);
 save('source',{source,cut,ms:t()-tick});
 assert.equal(cut.graph.sessions.length,5);
 assert.equal(cut.stagedVisible,0);assert.equal(cut.prepared.count,n);
 const mark=t();
 const point=await l.capture(source);
 save('point',{id:point.id,ready:point.ready,of:point.of,boot:point.disks.boot,ms:t()-mark});
 console.log(run,point.id,'ready');
 const settled=await Promise.allSettled(actions.map(async(op,i)=>{
   const m=await l.open('arm'+i,base,point,'resume');
   const before=await snap(m);
   save('arm'+i+'-before',{m,before});
   const raw=await execute(m,'try '+op);
   writeFileSync(dir+'/arm'+i+'.txt',raw+'\n');
   const observed=decode(raw);
   const {schema,replies,end,features}=observed;
   const result={shopper:replies.shopper,checkout:replies.checkout,features,
     price:schema.price,total:schema.cents,orders:schema.orders,columns:schema.columns,open:end.sessions.length};
   save('arm'+i,{op,m,observed,result});
   return {m,before,result};
 }));
 const errors=settled.filter(x=>x.status==='rejected').map(x=>x.reason.message);
 if(errors.length)throw new Error(errors.join('; ').slice(0,900));
 const arms=settled.map(x=>x.value);
 const decision=decide({contract,cut,cloned:arms.map(x=>x.before),results:arms.map(x=>x.result)});
 const after=await snap(source);
 assert.deepEqual(after,cut);
 const picked=decision.pick===null?null:arms[decision.pick].m;
 const receipt=picked?(await execute(picked,'probe')).split('\n').map(JSON.parse):null;
 save('decision',{...decision,receipt,after,elapsedMs:t()-mark,winner:picked?.vm??null});
 console.log(run,'selected',actions[decision.pick]??'abstain','prices',arms.map(a=>a.result.price));
 if(picked){
   assert.deepEqual(receipt,[{orders:1,...contract},cut.prepared,{count:1,sample:contract.cents}]);
 }
} catch(e){save('failure',{error:e.message});throw e}
finally{try{save('closed',await l.closeRun())}finally{await l.close()}}
