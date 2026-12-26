import {connect,GiB} from 'virtax';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
export const image="docker.io/library/postgres@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8";
const sig=(n=90000)=>({signal:AbortSignal.timeout(n)});
const asString=x=>Buffer.from(x).toString();
const cache={labels:{xqBase:'pg17-01'}};
export async function lab(name){
 assert(process.env.FORKLINE_LAB==="isolated"&&process.env.FORKLINE_ALLOW_VIRTAX==="yes");
 assert(/^q[a-z0-9]{2,12}$/.test(name));
 const c=await connect(),scope={labels:{xq:name}},opt=k=>({name:name+'-'+k,...scope});
 const getBase=async()=>{
   const disks=await c.disk.list(cache);
   assert(disks.length<=1);
   const base=disks.length?await c.image.oci(disks[0]):await c.image.oci(image,{name:"xq-pg17",...cache,...sig(280000)});
   assert.equal(base.reference,image);return base;
 };
 async function clear(){
   for(const d of await c.disk.list(cache)){
     assert.equal(d.name,'xq-pg17');assert.equal((await c.image.oci(d)).reference,image);
     await c.disk.remove(d);
   }
 }
 async function open(k,base,point=null,mode='origin',n=0,seed=1){
   const fresh=!point||mode!=='resume', o=opt(k);
   const net=await c.network.create(o);
   const disk=await c.disk.copy(point?point.disks.boot:base.disk,o);await c.waitForReady(disk,sig());
   const devices=[c.machine.device.net({name:'main',network:net,egress:[{action:'deny',to:'0.0.0.0/0'}]})];
   const spec=fresh?{from:{...base,disk:disk.id},cpus:1,memory:GiB(1),user:'postgres',workdir:'/tmp',whenItEnds:'stop',
     command:['/bin/bash'],args:['-c','while [ ! -e /tmp/xq."$1".ready ];do sleep 0.04;done; bash /tmp/xq.sh "$@" >/tmp/xq.log 2>&1 || touch /tmp/failed; exec sleep infinity','xq',mode,String(n),String(seed)]}
     :{from:await c.image.point(point,{disk,...sig()})};
   const m=await c.machine.create({...o,devices,...spec});await c.machine.until(m,'running',sig());
   return {vm:m.id,disk:disk.id,network:net.id,point:point?.id||null,mode};
 }
 async function shell(m,command,ms=90000){
   const r=await c.machine.exec(m.vm,['/bin/bash','-ec',command],{user:'postgres',cwd:'/tmp',...sig(ms)});
   if(r.code!==0)throw Error(m.vm+' code '+r.code+' '+(asString(r.output)+asString(r.errors)).slice(-1500));return asString(r.output).trim();
 }
 async function install(m){
   const body=readFileSync('xq.sh','utf8');
   await c.machine.fs.write(m.vm,'/tmp/xq.sh',body,{mode:0o644});
   assert.equal(asString(await c.machine.fs.read(m.vm,'/tmp/xq.sh')),body);
   await shell(m,'touch /tmp/xq.'+m.mode+'.ready');
 }
 async function capture(m) {
   const point=await c.waitForReady(await c.machine.capture(m.vm,opt('point')),sig(150000));
   assert(point.ready&&!point.failed&&!point.doubtful&&point.of===m.vm);
   return point;
 }
 async function stop(m){
   const a=await c.machine.get(m.vm);assert.equal(a.labels.xq,name);
   if(a.phase!=='stopped'){
     await c.machine.stop(a,{force:true});await c.machine.until(a,'stopped',sig(30000));
   }
   return (await c.machine.get(a)).phase;
 }
 async function remove(m){
   await stop(m);await c.machine.remove(m.vm);
 }
 async function counts(){
   const result={};for(const kind of ['machine','point','disk','network','port'])result[kind]=(await c[kind].list(scope)).length;return result;
 }
 async function closeRun(){
   for(let i=0;i<6;i++)try{
     for(const a of await c.machine.list(scope))await remove({vm:a.id});
     for(const kind of ['point','disk','network'])for(const x of (await c[kind].list(scope)).reverse())await c[kind].remove(x);
     const final=await counts();assert(Object.values(final).every(n=>!n));return final;
   }catch(e){if(i===5)throw e;await wait(1300)}
 }
 return {getBase,open,install,shell,capture,stop,remove,counts,closeRun,clear,close:()=>c.close()};
}
