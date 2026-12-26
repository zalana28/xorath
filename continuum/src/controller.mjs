// No SDK, file handles, client port or write authority. Replaced on unexpected exit.
import {nextStep} from './steps.mjs';
process.on('message',async msg=>{
  try{
    const {validate}=await import('./'+msg.recipe+'.mjs');
    process.send({id:msg.id,epoch:msg.epoch,step:nextStep(msg.view,validate)});
  }catch(e){process.send({id:msg.id,epoch:msg.epoch,error:e.message})}
});
process.on('disconnect',()=>process.exit(0));
