// Operator recovery after a monitor loss. Keep the first failure in the log.
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {supervise} from './watch.mjs';
const run=process.argv[2];
assert(/^x[a-z0-9]{3,18}$/.test(run));
const dir='runs/'+run;
const {job}=JSON.parse(readFileSync(dir+'/plan.json','utf8'));
assert.equal(job.run,run);
const log=(event,info={})=>appendFileSync(dir+'/events.jsonl',JSON.stringify({...info,event,at:Date.now()})+'\n',{flush:true});
const save=(name,value)=>writeFileSync(dir+'/'+name+'.json',JSON.stringify(value)+'\n',{flush:true});
await supervise(job,{dir,save,log},{host:process.argv[3]??'c'});
