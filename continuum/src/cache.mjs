// One read-only input image for a batch of independent single-host jobs.
// Never cache a PostgreSQL data directory, Point, guest, ranking or decision.
import assert from 'node:assert/strict';
import {platform} from './platform.mjs';
const run='xcachepg17';
const ctx=await platform(run);
try{
  const arg=process.argv[2];
  assert(['prepare','clear'].includes(arg));
  if(arg==='clear'){
    const counts=await ctx.counts();
    assert.equal(counts.machine+counts.point+counts.network+counts.port,0);
    assert(counts.disk<=1);
    if(counts.disk)await ctx.base(0);
    console.log(JSON.stringify(await ctx.clean()));
  }else{
    const image=await ctx.base(0);
    console.log(image.disk);
  }
}finally{await ctx.close()}
