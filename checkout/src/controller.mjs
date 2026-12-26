// A replaceable decision process. The trusted broker owns all guest handles.
import {once} from 'node:events';
import {decide} from './decide.mjs';
import assert from 'node:assert/strict';
const [start]=await once(process,'message');
const call=async(op,extra={})=>{
  process.send({op,epoch:start.epoch,...extra});
  const [reply]=await once(process,'message');
  if(reply.error)throw Error(reply.error);
  return reply;
};
if(start.old){
  const [next]=await once(process,'message');
  for(const op of ['capture','collect','select','check','commit','finish'])
    await assert.rejects(call(op),/FENCED/);
  await assert.rejects(call('commit',{epoch:next.epoch}),/FENCED/);
  process.send({complete:true});
}else{
  let state=await call('inspect');
  for(;;){
    if(state.phase==='done'){await call('finish');break}
    if(state.phase==='collected'){
      const choice=decide(state.cut,state.intent.cents,state.results);
      state=await call('select',{choice});
    }else{
      const op={requested:'capture',captured:'collect',partial:'collect',chosen:'check',checked:'commit'}[state.phase];
      assert(op,'unknown phase');
      state=await call(op);
    }
  }
}
process.disconnect();
