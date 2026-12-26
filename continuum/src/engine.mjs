// Durable transitions. No fault mode or list of expected crash sites is used here.
import assert from 'node:assert/strict';
import {actor} from './actor.mjs';
import {effect} from './journal.mjs';

export async function recover({job,store,prior,host,lab,observe,notify}){
  assert(['checkout','migration'].includes(job.recipe));
  const recipe=await import('./'+job.recipe+'.mjs');
  const controller=actor(job.recipe,recipe.validate,notify);
  const own=await store.claim(prior,host);
  let row=own.acquired;
  const epoch=row.state.epoch;
  const mark=(event,fields={})=>observe(event,{epoch,rev:row.rev,phase:row.state.phase,...fields});
  async function save(patch,event,extra={}){
    row=await own.update(row,patch);
    await mark(event,extra);
  }
  async function live(vm){
    const m=await lab.api.machine.get(vm.id);
    assert.equal(m.labels.xr10,job.run);
    if(m.phase!=='running'||m.wanted==='stopped')return false;
    assert.equal(m.on,vm.on);
    return true;
  }
  async function execute(slot,replacement=false){
    const cut=row.state.cut;
    const point=await lab.point(row.state.point.id);
    assert.equal(point.disks.boot,row.state.point.boot);
    assert(point.pinned?.on.includes(job.destination));
    for(let attempt=0;attempt<4;attempt++){
      await own.read();
      const role=(replacement?'replay':'arm')+'-'+slot+'-'+attempt;
      const vm=await lab.open(role,epoch,job.destination,{point});
      await mark('vm-running',{slot,vm,replacement,attempt});
      try{
        const observation=await recipe.branch(lab,vm,cut,job.actions[slot],async()=>{
          await mark('branch-ready',{slot,vm,replacement,attempt});
          if(!await live(vm))throw Error('branch no longer running');
        });
        return {vm,slot,observation};
      }catch(e){
        // A guest RPC with an unknown outcome is never replayed in-place.
        // Discard that private copy only. SQL assertions and policy errors
        // on a running VM always fail the trial.
        const unavailable=e.failure?.class==='unavailable' &&
          ['unreachable','broke','timed-out','outcome-unknown','does-not-answer'].includes(e.failure.code);
        const running=await live(vm);
        if(running){
          if(!unavailable)throw e;
          await own.read();
          await lab.stop(vm);
        }
        await mark('branch-lost',{slot,vm,attempt,code:unavailable?e.failure.code:'stopped'});
      }
    }
    throw Error('branch restart limit');
  }
  async function collect(){
    const done=row.state.completed.slice();
    const missing=job.actions.map((_,i)=>i).filter(i=>!done.some(r=>r.slot===i));
    assert(missing.length);
    // A recovery owns only the missing work. Journal each completed observation
    // before crediting it. Serialize CAS, but run the guests concurrently.
    let writes=Promise.resolve();
    const one=async i=>{
      const result=await execute(i);
      writes=writes.then(async()=>{
        done.push(result);
        done.sort((a,b)=>a.slot-b.slot);
        const full=done.length===job.actions.length;
        await save({completed:[...done],phase:full?'collected':'partial'},
          full?'collected':'partial',{slot:i,vm:result.vm,count:done.length});
      });
      await writes;
    };
    // Bound simultaneous boots and SQL scans on an 8-vCPU worker. Completed
    // VMs stay available for selection. There is no precomputed result.
    let cursor=0,failedSlot=false;
    async function queue(){
      while(!failedSlot&&cursor<missing.length){
        try{await one(missing[cursor++])}
        catch(e){failedSlot=true;throw e}
      }
    }
    const outcomes=await Promise.allSettled(Array.from({length:Math.min(missing.length,3)},queue));
    const failed=outcomes.find(r=>r.status==='rejected');
    if(failed)throw failed.reason;
  }
  async function verifyWinner(){
    const {selected,cut,completed,intent}=row.state;
    let candidate=selected;
    for(let attempt=0;attempt<4;attempt++){
      if(!await live(candidate.vm)){
        await mark('winner-lost',{vm:candidate.vm,slot:candidate.slot});
        const prior=candidate;
        candidate=await execute(candidate.slot,true);
        assert.deepEqual(candidate.observation,prior.observation,'winner evidence changed on replay');
        const results=completed.map(r=>r.slot===candidate.slot?candidate.observation:r.observation);
        assert.equal(recipe.validate(cut,intent,results).pick,candidate.slot);
        await mark('replayed',{old:prior.vm,vm:candidate.vm,slot:candidate.slot});
      }
      let receipt;
      try{
        receipt=await recipe.publish(lab,candidate.vm,intent);
      }catch(err){
        if(await live(candidate.vm))throw err;
        continue;
      }
      await save({phase:'checked',selected:candidate,receipt},'checked',{vm:candidate.vm});
      return;
    }
    throw Error('winner restart limit');
  }
  try{
    await mark('owner',{host,prior:prior.rev});
    // A handover to a different worker before confirmation cannot inherit
    // a safe cut. Refuse immediately, without touching an unreachable VM.
    // Cleanup runs after the witness has observed the worker's final status.
    const unsafe=prior.state.host==='a'&&host==='b'&&['requested','captured'].includes(row.state.phase);
    if(unsafe){
      await save({phase:'done',result:'source-unavailable'},'refused',{reason:'source-unavailable'});
    }
    // A broker may die before the creation RPC returns. Never trust those
    // orphaned copies as observations. Keep every journaled identity.
    if(epoch>1&&!unsafe){
      const keep=[row.state.source,row.state.selected?.vm,...row.state.completed.map(x=>x.vm)]
        .filter(Boolean).map(x=>x.id);
      const retired=await lab.retire(epoch,keep,own.read);
      await mark('reconciled',{keep,retired});
    }
    for(let pass=0;pass<32;pass++){
      const s=row.state;
      const {pid,step}=await controller.next(s);
      await mark('dispatch',{pid,op:step.op});
      switch(step.op){
        case 'capture': {
          const {vm,cut}=await recipe.prepare(lab,epoch,job);
          await mark('source',{vm,cut});
          const p=await lab.capture(vm,epoch);
          const point={id:p.id,of:p.of,boot:p.disks.boot};
          await save({phase:'captured',source:vm,cut,point},'captured',{point});
          break;
        }
        case 'secure': {
          const p=await lab.point(s.point.id);
          assert(p.of===s.source.id&&p.disks.boot===s.point.boot);
          const frozen=await lab.freeze(s.source);
          const proof=await lab.pin(p,job.destination);
          await save({phase:'safe',proof,frozen},'safe',{proof,frozen});
          break;
        }
        case 'collect':
          await collect();
          break;
        case 'decide': {
          const {choice}=step;
          if(choice.pick===null){
            await save({phase:'done',result:choice.reason,choice},'refused',{choice});
            break;
          }
          const selected=s.completed[choice.pick];
          await save({phase:'chosen',choice,selected},'chosen',{choice,vm:selected.vm});
          break;
        }
        case 'check':
          await verifyWinner();
          break;
        case 'commit': {
          if(s.version!==1||s.price!==s.intent.cents){
            await save({phase:'done',result:'drift'},'refused',{reason:'drift'});
            break;
          }
          await mark('precommit',{vm:s.selected.vm});
          if(!await live(s.selected.vm)){
            await verifyWinner();
            break;
          }
          const patch=effect(s,s.receipt);
          await save(patch,'committed',{order:patch.order[0],vm:s.selected.vm});
          break;
        }
        case 'finish':
          await mark('terminal',{result:s.result,writer:s.order[0]?.writer});
          return row;
        default:throw Error('unexpected controller operation');
      }
    }
    throw Error('too many transitions');
  }finally{
    await controller.close();
  }
}
