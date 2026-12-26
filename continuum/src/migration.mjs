// Reuse the broker, Point, generation checks, publication and cleanup unchanged.
// SQL statements are fixed in the guest. A request cannot supply executable SQL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const program=readFileSync(new URL('./migration.sh',import.meta.url),'utf8');
const cmd='bash /tmp/migration.sh ';
const inspect=async(ctx,vm,mode)=>JSON.parse(await ctx.shell(vm,cmd+mode));

export async function prepare(ctx,epoch,job){
  const origin=await ctx.base(epoch);
  const vm=await ctx.open('origin',epoch,job.source,{origin});
  await ctx.write(vm,'/tmp/migration.sh',program);
  await ctx.shell(vm,`nohup bash /tmp/migration.sh init >/tmp/migration.log 2>&1 </dev/null &
for i in {1..950}; do if test -f /var/lib/postgresql/price_v2/held; then sync;exit 0;fi;sleep .08;done; tail /tmp/migration.log;exit 1`);
  const cut=await inspect(ctx,vm,'snapshot');
  assert.equal(cut.visible,19999);
  assert.equal(cut.logRows,19999);
  assert.equal(cut.lastVisible,false);
  assert(cut.pid&&cut.xid&&cut.granted&&cut.state==='idle in transaction');
  return {vm,cut};
}
export async function branch(ctx,vm,cut,action,ready){
  assert(['exact','truncate','scale'].includes(action));
  const before=await inspect(ctx,vm,'snapshot');
  assert.deepEqual(before,cut);
  await ready();
  return {before,audit:await inspect(ctx,vm,'apply '+action)};
}
function qualifies(a,intent){
  assert(a.format===intent.to&&a.rows===intent.rows&&a.expected===intent.rows);
  assert.deepEqual(a.bounds,[1,intent.rows]);
  assert.equal(a.missing,0);
  assert.equal(a.invalidSource,0);
  assert.equal(a.sourceCents,intent.cents);
  assert(Number.isInteger(a.mismatches)&&a.mismatches>=0&&a.mismatches<=intent.rows);
  return a.mismatches===0&&a.migratedCents===intent.cents&&a.lastCents===169983;
}
export function validate(cut,intent,observations){
  assert.equal(observations.length,3);
  assert.deepEqual(intent,{ref:'price-v2',rows:20000,to:'numeric(12,2)',cents:-170000});
  assert.equal(cut.mode,'RowExclusiveLock');
  assert(cut.xid&&cut.granted&&cut.state==='idle in transaction'&&cut.visible===19999&&!cut.lastVisible);
  const ok=observations.map(({before,audit})=>{
    assert.deepEqual(before,cut);
    assert.equal(audit.writer,cut.xid);
    return qualifies(audit,intent);
  });
  const n=ok.filter(Boolean).length;
  return {ok,pick:n===1?ok.indexOf(true):null,reason:n===1?'unique':n?'ambiguous':'impossible'};
}
export async function publish(ctx,vm,intent){
  const audit=await inspect(ctx,vm,'inspect');
  assert(qualifies(audit,intent));
  return {writer:vm.id,audit};
}
