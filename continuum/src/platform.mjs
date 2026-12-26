// Virtax I/O only. Every disposable object is scoped by run, owner generation and role.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {connect,GiB} from 'virtax';
import {image} from '../../postgres/src/lab.mjs';

const deadline = (ms=120000) => ({signal:AbortSignal.timeout(ms)});
const kinds=['machine','point','disk','network','port'];
export async function platform(run){
  assert(process.env.FORKLINE_LAB==='isolated' && process.env.FORKLINE_ALLOW_VIRTAX==='yes');
  assert(/^x[0-9a-z]{3,18}$/.test(run));
  const api=await connect();
  const scope={labels:{xr10:run}};
  const owns=x=>assert.equal(x.labels?.xr10,run,'resource outside this rehearsal');
  function tag(role,epoch){
    assert(/^[a-z0-9-]+$/.test(role) && Number.isSafeInteger(epoch) && epoch>=0);
    return {name:run+'-'+epoch+'-'+role, labels:{xr10:run,generation:String(epoch),slot:role}};
  }
  async function base(epoch){
    if(run!=='xcachepg17'&&process.env.XR_CACHED_IMAGE){
      const cached=await api.disk.get(process.env.XR_CACHED_IMAGE);
      assert(cached.labels.xr10==='xcachepg17'&&cached.labels.slot==='base'&&cached.ready);
      const imageSpec=await api.image.oci(cached);
      assert.equal(imageSpec.reference,image);
      return imageSpec;
    }
    const desc=tag('base',epoch);
    const found=await api.disk.list({labels:desc.labels});
    assert(found.length<=1);
    const spec=found.length?await api.image.oci(await api.waitForReady(found[0],deadline(250000))):
      await api.image.oci(image,{...desc,...deadline(250000)});
    assert.equal(spec.reference,image);
    return spec;
  }
  async function open(role,epoch,on,{origin,point,diskOnly=false}){
    assert(['worker-a','worker-b','worker-0'].includes(on));
    const desc=tag(role,epoch);
    const network=await api.network.create(desc);
    const disk=await api.waitForReady(await api.disk.copy(point?point.disks.boot:origin.disk,desc),deadline());
    const devices=[api.machine.device.net({name:'main',network,egress:[{action:'deny',to:'0.0.0.0/0'}]})];
    const spec=point&&!diskOnly?{from:await api.image.point(point,{disk,...deadline()})}:
      {from:{...origin,disk:disk.id},cpus:1,memory:GiB(1),user:'postgres',workdir:'/tmp',
       whenItEnds:'stop',command:['/bin/bash'],args:['-c','exec sleep infinity']};
    const vm=await api.machine.create({...desc,devices,on,...spec});
    await api.machine.until(vm,'running',deadline());
    const observed=await api.machine.get(vm);
    owns(observed);
    assert.equal(observed.on,on);
    return {id:vm.id,on:observed.on,disk:disk.id,network:network.id,from:point?.id??null,role,epoch,diskOnly};
  }
  async function shell(vm,cmd,timeout=120000){
    const r=await api.machine.exec(vm.id,['/bin/bash','-ec',cmd],
      {user:'postgres',cwd:'/tmp',...deadline(timeout)});
    const out=Buffer.from(r.output).toString().trim();
    if(r.code!==0) throw Error(vm.id+' returned '+r.code+': '+(out+' '+Buffer.from(r.errors).toString()).slice(-900));
    return out;
  }
  async function write(vm,path,body){
    await api.machine.fs.write(vm.id,path,Buffer.from(body),{mode:0o600});
    assert.equal(Buffer.from(await api.machine.fs.read(vm.id,path)).toString(),body);
  }
  async function freeze(vm){
    const m=await api.machine.get(vm.id);
    owns(m);
    assert.equal(m.on,vm.on);
    if(m.phase!=='paused'){
      if(m.wanted!=='paused')await api.machine.pause(m);
      await api.machine.until(m,'paused',deadline(45000));
    }
    const final=await api.machine.get(m);
    assert.equal(final.phase,'paused');
    return {id:m.id,on:final.on,from:m.phase,to:final.phase};
  }
  async function stop(vm){
    const m=await api.machine.get(vm.id);
    owns(m);
    if(m.phase!=='stopped'){
      await api.machine.stop(m,{force:true});
      await api.machine.until(m,'stopped',deadline(45000));
    }
    const final=await api.machine.get(m);
    assert.equal(final.phase,'stopped');
    return {id:m.id,from:m.phase,to:final.phase};
  }
  async function capture(vm,epoch){
    const p=await api.waitForReady(await api.machine.capture(vm.id,tag('point',epoch)),deadline(240000));
    assert(p.ready&&!p.failed&&!p.doubtful&&p.of===vm.id);
    return p;
  }
  async function pin(p,on){
    const start=Date.now();
    let current=await api.point.pin(p,{on:[on]});
    const initial=current.pinned?.on??[];
    while(!current.pinned?.on.includes(on)){
      assert(Date.now()-start<240000,'pin timed out: '+current.pinned?.waiting);
      await wait(250);
      current=await api.point.get(p);
    }
    owns(current);
    assert(current.ready&&!current.failed&&!current.doubtful);
    return {id:p.id,of:p.of,boot:p.disks.boot,ready:current.ready,initial,pinned:current.pinned,ms:Date.now()-start};
  }
  async function point(id){
    const p=await api.point.get(id);
    owns(p);
    assert(p.ready&&!p.failed&&!p.doubtful);
    return p;
  }
  async function counts(global=false){
    const result={};
    for(const kind of kinds)result[kind]=(await api[kind].list(global?{}:scope)).length;
    return result;
  }
  async function retire(epoch,keep,stillOwner){
    const retired=[];
    for(const m of await api.machine.list(scope)){
      owns(m);
      const generation=Number(m.labels.generation);
      if(keep.includes(m.id)||!(generation>0&&generation<epoch)||m.phase==='stopped')continue;
      if(m.on&&(await api.node.get(m.on)).health==='dead')continue;
      await stillOwner();
      retired.push(await stop(m));
    }
    return retired;
  }
  async function clean(){
    for(let t=0;;t++){
      try{
        for(const m of await api.machine.list(scope)){
          owns(m);
          const dead=m.on && (await api.node.get(m.on)).health==='dead';
          // A dead worker cannot report a final phase. Virtax still requires
          // the desired phase to be stopped before removing its assignment.
          if(dead){
            if(m.wanted!=='stopped')await api.machine.stop(m,{force:true});
            assert.equal((await api.machine.get(m)).wanted,'stopped');
          }else await stop(m);
          await api.machine.remove(m);
        }
        for(const k of ['point','disk','network']){
          for(const x of (await api[k].list(scope)).reverse()){
            owns(x);
            if(k==='point'&&x.pinned)await api.point.unpin(x);
            await api[k].remove(x);
          }
        }
        const state=await counts();
        assert(Object.values(state).every(x=>x===0));
        return state;
      }catch(e){
        if(t>=8)throw e;
        await wait(1100);
      }
    }
  }
  return {api,base,open,shell,write,stop,freeze,capture,pin,point,counts,clean,retire,close:()=>api.close()};
}
