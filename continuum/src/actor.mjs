import {fork} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {nextStep,publicView} from './steps.mjs';

export function actor(recipe,validate,notify){
  let current, restarts=0;
  function boot(){
    if(++restarts>10)throw Error('controller restart limit');
    const child=fork(new URL('./controller.mjs',import.meta.url),[],{
      env:{PATH:process.env.PATH},stdio:['ignore','ignore','inherit','ipc']
    });
    child.on('error',()=>{}); // send failures are surfaced to the pending request below
    const exited=once(child,'exit').catch(()=>[null,'IPC']);
    const instance={child,exited};
    current=instance;
    exited.then(([code,signal])=>{
      notify('controller-exit',{pid:child.pid,code,signal});
      if(current===instance)current=null;
    });
    notify('controller-start',{pid:child.pid});
    return instance;
  }
  async function next(state){
    const view=publicView(state);
    for(;;){
      const {child,exited}=current??boot();
      const id=randomUUID(),epoch=state.epoch;
      const response=new Promise((resolve,reject)=>{
        child.once('message',resolve);
        child.send({id,epoch,recipe,view},err=>{ if(err)resolve(null) });
      });
      const msg=await Promise.race([response,exited.then(()=>null)]);
      if(!msg){
        if(child.connected)child.kill('SIGTERM');
        await exited;
        continue;
      }
      assert.equal(msg.epoch,epoch);
      assert.equal(msg.id,id);
      assert(!msg.error,msg.error);
      assert.deepEqual(msg.step,nextStep(view,validate),'invalid controller response');
      return {step:msg.step,pid:child.pid};
    }
  }
  async function close(){
    if(!current)return;
    const {child,exited}=current;
    if(child.connected)child.disconnect();
    await exited;
  }
  return {next,close};
}
