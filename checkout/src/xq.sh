#!/usr/bin/env bash
# One fresh PG17 cluster per synthetic checkout, no TCP listener.
set -euo pipefail
umask 077
export PATH="/usr/lib/postgresql/17/bin:$PATH"
dir=/var/lib/postgresql/checkout
export PGHOST=$dir PGDATA=$dir/data PGDATABASE=postgres PGUSER=postgres PGAPPNAME=inspector
q(){ psql -XqtA -v ON_ERROR_STOP=1 "$@"; }
value(){ q -c "$1"; }
waitfor(){
  for _ in {1..240};do if [[ $(value "$1") == t ]];then return;fi; sleep .05;done
  echo "timeout $1" >&2
  tail -5 postgres.log >&2
  exit 2
}
waitlock(){ waitfor "select count(*)=1 from pg_stat_activity where application_name='$1' and wait_event_type='Lock'"; }
if [[ $1 == origin ]];then
  mkdir "$dir"; cd "$dir"
  initdb -D "$PGDATA" --encoding=UTF8 --no-locale -A trust >init.log
  cat >> "$PGDATA/postgresql.conf" <<CFG
listen_addresses=''
unix_socket_directories='$dir'
autovacuum=off
jit=off
shared_buffers='32MB'
CFG
  pg_ctl start -w -D "$PGDATA" -l postgres.log
  q <<'SQL'
CREATE TABLE inventory (sku int primary key, units int check(units between 0 and 1), cents int check(cents between 7601 and 7631), coupons int check(coupons between 0 and 1));
INSERT INTO inventory VALUES (41,1,7631,0);
CREATE TABLE sales (ref text primary key, sku int, cents int);
CREATE TABLE ranking (k int primary key, score int not null);
CREATE TABLE deadlock_test (id int primary key, touches int NOT NULL);
INSERT INTO deadlock_test VALUES(1,0),(2,0);
CREATE FUNCTION checkout(r text, amount int) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE paid int; state text;
BEGIN
  PERFORM 1 FROM inventory WHERE sku=41 FOR UPDATE;
  SELECT cents INTO paid FROM sales WHERE ref=r;
  IF FOUND THEN
    state:=CASE WHEN paid=amount THEN 'retry' ELSE 'conflict' END;
  ELSE
    UPDATE inventory SET units=units-1 WHERE sku=41 AND units>0 RETURNING cents INTO paid;
    IF FOUND THEN
      INSERT INTO sales VALUES(r,41,paid);
      state:='sold';
    ELSE
      state:='sold-out';
    END IF;
  END IF;
  RETURN jsonb_build_object('pid',pg_backend_pid(),'ref',r,'status',state,'cents',paid);
END $$;
SQL
  # A fixed duration simulates a long stock reconciliation. No controller release.
  PGAPPNAME=worker psql -XqtA -v ON_ERROR_STOP=1 >worker.out 2>worker.err <<'SQL' &
BEGIN;
LOCK TABLE inventory IN ACCESS SHARE MODE;
INSERT INTO ranking SELECT i,i*3 FROM generate_series(1,20000) i;
SELECT pg_sleep(28);
COMMIT;
SQL
  echo "$!" >worker.pid
  waitfor "select count(*)=1 from pg_stat_activity where application_name='worker' and wait_event='PgSleep'"
  read -r a b c </tmp/offer
  : >/tmp/offer
  for name in feed_a feed_b coupon; do
    case $name in feed_a) delta=$a;;feed_b) delta=$b;;coupon) delta=$c;; esac
    [[ $delta =~ ^[0-9]{1,2}$ ]]
    PGAPPNAME=$name psql -XqtA -v ON_ERROR_STOP=1 >"$name.out" 2>"$name.err" <<SQL &
BEGIN;
CREATE TEMP TABLE offer (discount int) ON COMMIT DROP;
INSERT INTO offer VALUES ($delta);
LOCK TABLE inventory IN ACCESS EXCLUSIVE MODE;
UPDATE inventory SET cents=greatest(7601,cents-(SELECT discount FROM offer)),
 coupons=coupons+case when current_setting('application_name')='coupon' then 1 else 0 end;
COMMIT;
SQL
    echo "$!" >"$name.pid"
    waitlock "$name"
  done
  for name in buyer rival;do
    PGAPPNAME=$name psql -XqtA -v ON_ERROR_STOP=1 >"$name.out" 2>"$name.err" <<SQL &
BEGIN;
LOCK TABLE inventory IN ACCESS EXCLUSIVE MODE;
SELECT checkout('$name',7606);
COMMIT;
SQL
    echo "$!" >"$name.pid"
    waitlock "$name"
  done
  touch /tmp/boot.origin
  wait
  exec sleep infinity
fi
cd "$dir"
case "$1" in
 snapshot)
   q <<'SQL'
SELECT json_build_object('start',pg_postmaster_start_time(),'engine',version(),
 'id',(SELECT system_identifier::text FROM pg_control_system()),
 'sessions',json_agg(json_build_object('name',a.application_name,'pid',a.pid,
 'xid',a.backend_xid,'state',a.state,'txn',a.xact_start,'started',a.backend_start,
 'request',a.query,'event',a.wait_event,'mode',l.mode,'granted',l.granted,'since',l.waitstart,
 'blocks',array(select i from unnest(pg_blocking_pids(a.pid)) i order by i)) order by a.application_name))
FROM pg_stat_activity a JOIN pg_locks l ON a.pid=l.pid AND l.locktype='relation'
AND l.relation='inventory'::regclass
WHERE a.application_name in ('worker','feed_a','feed_b','coupon','buyer','rival');
SQL
   for name in worker feed_a feed_b coupon buyer rival;do
     pid=$(cat "$name.pid")
     printf '%s %s ' "$name" "$pid"
     readlink /proc/"$pid"/fd/* |grep '^socket:' |sort |tr '\n' ' '
     echo
   done
   ;;
 try)
   [[ $2 =~ ^[0-7]$ ]]
   mask=$2
   bit=1
   for feed in feed_a feed_b coupon;do
     if (( !(mask & bit) ));then
       sent=$(value "select pg_cancel_backend(pid) from pg_stat_activity where application_name='$feed' and wait_event_type='Lock' and datname=current_database() and usename=current_user")
       [[ $sent == t ]]
       waitfor "select count(*)=0 from pg_stat_activity where application_name='$feed'"
     fi
     bit=$((2*bit))
   done
   for _ in {1..420};do
     if test -s rival.out && test -s buyer.out;then break;fi
     sleep .1
   done
   waitfor "select count(*)=0 from pg_stat_activity where application_name in ('worker','feed_a','feed_b','coupon','buyer','rival')"
   cat buyer.out rival.out
   value "select json_build_object('units',units,'price',cents,'coupons',coupons,'orders',(select json_agg(sales) from sales),'ranked',(select count(*) from ranking),'wrong',(select count(*) from ranking where score<>k*3),'writer',(select min(xmin::text) from ranking),'writers',(select count(distinct xmin::text) from ranking)) from inventory"
   ;;
 probe)
   value "select checkout('buyer',7606)"
   value "select checkout('buyer',7607)"
   value "select json_build_object('orders',count(*),'total',sum(cents),'units',(select units from inventory)) from sales"
   ;;
 race)
   # Hold opposite first rows until both transactions are present.
   for i in 1 2; do
     PGAPPNAME="race$i" psql -XqtA -v ON_ERROR_STOP=1 -v VERBOSITY=verbose >"race$i.out" 2>"race$i.err" <<SQL &
SET deadlock_timeout='200ms';
BEGIN;
UPDATE deadlock_test SET touches=touches+1 WHERE id=$i;
\! touch gate$i; for n in \$(seq 1 150);do test -f gate$((3-i)) && break; sleep .04;done
UPDATE deadlock_test SET touches=touches+1 WHERE id=$((3-i));
COMMIT;
SQL
   done
   wait
   grep -h '40P01' race?.err
   value "select json_agg(touches order by id) from deadlock_test"
   value "update deadlock_test set touches=touches+1"
   value "select json_agg(touches order by id) from deadlock_test"
   ;;
 *) exit 5;;
esac
