// The cold twin gets a writable copy of the very same boot disk. No initdb,
// SQL replay, or data edits. Refuse to mistake failure to start for lost sessions.
import assert from 'node:assert/strict';
const sql=`
set -euo pipefail
export PATH=/usr/lib/postgresql/17/bin:$PATH
export PGUSER=postgres PGDATABASE=postgres PGHOST=/var/lib/postgresql/checkout
export PGDATA=$PGHOST/data PGAPPNAME=inspector
cd "$PGHOST"
test "$(cat "$PGDATA/PG_VERSION")" = 17
pg_ctl -D "$PGDATA" -l cold-start.log -w start >cold-ctl.log || { tail cold-start.log;exit 1; }
psql -XqtA -v ON_ERROR_STOP=1 <<'SQL'
SELECT json_build_object('id',(SELECT system_identifier::text FROM pg_control_system()),
  'engine',version(),'start',pg_postmaster_start_time(),
  'sessions',(SELECT count(*) FROM pg_stat_activity WHERE
    application_name IN ('worker','feed_a','feed_b','coupon','buyer','rival')),
  'locks',(SELECT count(*) FROM pg_locks WHERE relation='inventory'::regclass AND NOT granted),
  'orders',(SELECT count(*) FROM sales),'ranked',(SELECT count(*) FROM ranking),
  'units',units,'cents',cents,'ready',NOT pg_is_in_recovery())
FROM inventory WHERE sku=41;
SQL
grep -Ei 'database system was interrupted|redo starts|redo done|database system is ready' cold-start.log || true
`;
export async function control({admin,final,save}){
  const s=final.state;
  const point=await admin.point(s.point.id);
  const origin=await admin.base(s.source.epoch);
  assert.equal(s.point.boot,point.disks.boot);
  const start=Date.now();
  const vm=await admin.open('cold',s.epoch,'worker-b',{origin,point,diskOnly:true});
  const [line,...log]=(await admin.shell(vm,sql)).split('\n');
  const actual=JSON.parse(line);
  save('control',{vm,boot:point.disks.boot,actual,log,ms:Date.now()-start});
  assert.equal(actual.id,s.cut.db.id);
  assert.equal(actual.engine,s.cut.db.engine);
  assert.notEqual(actual.start,s.cut.db.start);
  assert.equal(actual.ready,true);
  assert.equal(actual.sessions,0);
  assert.equal(actual.ranked,0);
  assert.equal(actual.locks,0);
  assert.equal(actual.orders,0);
  assert.equal(actual.units,1);
  assert.equal(actual.cents,7631);
}
