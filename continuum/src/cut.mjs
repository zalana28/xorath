import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const program=readFileSync(new URL('./reservation.sh',import.meta.url),'utf8');
export async function snapshot(ctx,vm){
  const [line,...sockets]=(await ctx.shell(vm,'bash /tmp/xq.sh snapshot')).split('\n');
  const db=JSON.parse(line);
  assert.equal(db.sessions.length,6);
  assert.equal(sockets.length,6);
  return {db,sockets};
}
export async function source(ctx,epoch,where,offers){
  assert(offers.length===3&&offers.every(n=>Number.isInteger(n)&&n>0&&n<30));
  const origin=await ctx.base(epoch);
  const vm=await ctx.open('origin',epoch,where,{origin});
  await ctx.write(vm,'/tmp/offer',offers.join(' ')+'\n');
  await ctx.write(vm,'/tmp/xq.sh',program);
  await ctx.shell(vm,`nohup bash /tmp/xq.sh origin >/tmp/xq.log 2>&1 </dev/null &
for i in {1..950};do if test -f /tmp/boot.origin; then exit 0;fi;sleep .08;done;tail /tmp/xq.log;exit 1`);
  // Give the disk-only control the same durable config, metadata and WAL.
  // This does not commit the open SQL transaction or release its locks.
  await ctx.shell(vm,'sync');
  return {vm,cut:await snapshot(ctx,vm)};
}
