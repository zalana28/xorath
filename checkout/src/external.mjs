// Runs outside the PostgreSQL VM. The initial HTTP request spans the rehearsal.
import {writeFileSync} from 'node:fs';
const [port,dir]=process.argv.slice(2);
const send=async(ref,cents)=>{
  const reply=await fetch('http://127.0.0.1:'+port+'/checkout',{
    method:'POST',body:JSON.stringify({ref,sku:41,cents}),
    headers:{'content-type':'application/json','connection':'close'},
    signal:AbortSignal.timeout(320000)
  });
  return {status:reply.status,body:await reply.json()};
};
const start=Date.now();
const first=await send('buyer',7606);
const retry=await send('buyer',7606);
const conflict=await send('buyer',7607);
const rival=await send('rival',7606);
writeFileSync(dir+'/external.json',JSON.stringify({start,end:Date.now(),first,retry,conflict,rival},null,2)+'\n');
