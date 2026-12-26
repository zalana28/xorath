// Minimal remote child monitor. stdin/stdout is carried over SSH, never public.
import {fork} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const child=fork(new URL('./broker.mjs',import.meta.url),[process.argv[2]],{
  env:{...process.env,XR_ETCD_PORT:process.env.XR_ETCD_PORT||'2379'},stdio:['ignore','inherit','inherit','ipc']
});
const line=p=>console.log(JSON.stringify(p));
const input=createInterface({input:process.stdin});
let controller;
child.on('message',p=>{
  if(p.event==='controller-start')controller=p.pid;
  if(p.event==='controller-exit'&&controller===p.pid)controller=null;
  line(p);
});
child.on('exit',(code,signal)=>{
  line({event:'broker-exit',broker:child.pid,code,signal,time:Date.now()});
  input.close();
  process.stdin.destroy();
});
input.on('line',text=>{
  const msg=JSON.parse(text);
  if(msg.kill==='broker'){
    assert(child.kill('SIGKILL'));
  }else if(msg.kill==='controller'){
    assert(controller&&msg.pid===controller);
    const stat=readFileSync('/proc/'+controller+'/status','utf8');
    assert.equal(Number(stat.match(/^PPid:\s+(\d+)/m)[1]),child.pid);
    process.kill(controller,'SIGKILL');
    child.send({seq:msg.seq});
  }else if(child.connected)child.send(msg);
});
input.on('close',()=>{if(child.connected)child.send({close:true})});
