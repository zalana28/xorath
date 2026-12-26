#!/bin/bash
# Only run as postgres in a dedicated, private, disposable guest.
set -euo pipefail
export PATH="/usr/lib/postgresql/17/bin:$PATH"
dir=/var/lib/postgresql/xq
export PGHOST=$dir PGDATA=$dir/data PGDATABASE=postgres PGUSER=postgres PGAPPNAME=inspector
export PGOPTIONS="-c timezone=UTC"
action=$1
shift
q(){ psql -XqtA -v ON_ERROR_STOP=1 "$@"; }
v(){ q -c "$1"; }
tick(){ date +%s%3N; }
wait_file(){
  local i
  for ((i=0; i<$2; i++)); do
    if test -e "$1";then return;fi
    if test -f /tmp/failed; then break;fi
    sleep .05
  done
  tail -12 /tmp/xq.log >&2 || :
  for f in *.err;do test ! -s "$f" || tail -4 "$f" >&2;done
  echo "waiting for $1" >&2
  exit 2
}
# pg_locks.waitstart differentiates an actual waiter from a reissued statement.
graph(){
 q <<'SQL'
SELECT json_build_object(
 'start',pg_postmaster_start_time(),
 'engine',version(),
 'dbid',(SELECT system_identifier::text FROM pg_control_system()),
 'sessions',coalesce(json_agg(json_build_object(
 'app',a.application_name,'pid',a.pid,'xid',a.backend_xid::text,
 'started',a.backend_start,'txn',a.xact_start,'issued',a.query_start,
 'state',a.state,'type',a.wait_event_type,'event',a.wait_event,'sql',a.query,
 'mode',l.mode,'granted',l.granted,'since',l.waitstart,
 'blockers',array(select x from unnest(pg_blocking_pids(a.pid)) x order by x)
 ) ORDER BY a.application_name), '[]'::json))
FROM pg_stat_activity a LEFT JOIN pg_locks l ON
 l.pid=a.pid AND l.locktype='relation' AND l.relation=(SELECT oid FROM pg_class WHERE relname='catalog')
WHERE a.application_name IN ('reindexer','feed_a','feed_b','shopper','checkout');
SQL
}
sockets(){
 for name in reindexer feed_a feed_b shopper checkout;do
   pid=$(cat "$name.pid")
   printf '%s %s ' "$name" "$pid"
   readlink /proc/"$pid"/fd/* | grep -E '^socket:' |sort |tr '\n' ' '
   echo
 done
}
validate(){
 q <<'SQL'
SELECT json_build_object('count',count(*),'sum',coalesce(sum(score),0),
 'fingerprint',md5(coalesce(string_agg(id::text||'='||score::text,',' ORDER BY id),'')),
 'published_by',min(xmin::text),'writers',count(distinct xmin::text))
FROM features;
SQL
}
prepare(){
  q -v n="$1" -v seed="$2" <<'SQL'
CREATE TABLE catalog(id integer primary key, price integer not null, listing text not null);
CREATE TABLE features(id integer primary key, score integer not null);
CREATE TABLE changes(feed text PRIMARY KEY, delta int NOT NULL);
CREATE TABLE orders(ref text primary key, sku integer not null, cents integer not null);
INSERT INTO catalog
SELECT i, 950+((i*17+:seed*37)%7700),
 format('Item %s from collection %s. %s %s %s %s %s %s %s. Model %s weighs %s grams. %s %s %s.',
 i,(i*3+:seed)%101,
 (ARRAY['Compact','Waterproof','Durable','Breathable','Premium','Lightweight','Handmade'])[1+(i+:seed)%7],
 (ARRAY['day pack','running bag','trail backpack','commuter pack','cycle pouch'])[1+i%5],
 (ARRAY['with recycled nylon lining','with a padded laptop sleeve','with adjustable shoulder straps'])[1+i%3],
 (ARRAY['for family travel','for city streets','for long distance hiking','for short weekend rides'])[1+i%4],
 (ARRAY['in slate blue','in moss green','in charcoal grey'])[1+(i/5)%3],
 'includes a removable zip pocket, a secure clip, reinforced water bottle storage and an adjustable waist belt.',
 'Reflective details help with visibility after dark', i%913,250+i%1100,
 'The flexible back panel and a smooth outer finish allow this bag to slide under an airline seat.',
 'Store flat when empty. Wipe gently with a clean cloth. Allow the fabric to dry fully before folding.',
 'Ships with an illustrated care guide and a two year repair warranty from the original manufacturer.')
 FROM generate_series(1,:n) AS i;
ANALYZE catalog;
CHECKPOINT;
SQL
}
wait_locked(){
 for i in {1..100};do
   test "$(v "select count(*) from pg_stat_activity where application_name='$1' and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0")" = 1 && return
 done
 echo "no wait for $1" >&2;exit 3
}
client(){
 PGAPPNAME="$1" psql -XqtA -v ON_ERROR_STOP=1 -c "$2" >"$1.out" 2>"$1.err" &
 echo "$!" >"$1.pid"
 wait_locked "$1"
}
launch(){
  local label=$1 n=$2 seed=$3
  local sku=$((1 + seed*151 % n)) ref="order-$seed"
  echo "$sku" >sku
  echo "$ref" >ref
  test ! -f release.sql && test ! -f ready && test ! -f work.done
  printf 'BEGIN;\n' >job.sql
    cat >>job.sql <<'SQL'
INSERT INTO features
SELECT id,round(1000000 * ts_rank_cd(to_tsvector('english',listing),
  to_tsquery('english','(travel | trail | lightweight | waterproof) & (bag | pack | hiking)')))::integer
FROM catalog;
SQL
  # Keep the same read lock even when the computation was checkpointed outside the DB.
  echo 'LOCK TABLE catalog IN ACCESS SHARE MODE;' >>job.sql
  if test "$label" = origin;then echo "COPY features TO '$dir/checkpoint.bin' (FORMAT binary);" >>job.sql;fi
  cat >>job.sql <<'SQL'
\o exported.id
SELECT pg_export_snapshot();
\o prepared.json
SELECT json_build_object('count',count(*),'sum',sum(score),
 'fingerprint',md5(string_agg(id::text||'='||score::text,',' ORDER BY id)),
 'published_by',pg_current_xact_id()::text,'writers',count(distinct xmin::text)) FROM features;
\o
\! touch work.done; while [ ! -f release.sql ]; do sleep 0.08; done
\i release.sql
SQL
  local started=$(tick)
  PGAPPNAME=reindexer psql -XqtA -v ON_ERROR_STOP=1 -f job.sql >reindexer.out 2>reindexer.err &
  echo "$!" > reindexer.pid
  wait_file work.done 8200
  echo $(( $(tick) - started )) >work.ms
  validate >hidden.json
  v "BEGIN ISOLATION LEVEL REPEATABLE READ; SET TRANSACTION SNAPSHOT '$(cat exported.id)'; SELECT count(*) FROM features; COMMIT" >imported.count
  read -r da db </tmp/inputs
  : >/tmp/inputs
  # Previous writes in each open transaction are invisible to other sessions.
  for feed in feed_a feed_b;do
    delta=$da
    if test "$feed" = feed_b;then delta=$db;fi
    PGAPPNAME="$feed" psql -XqtA -v ON_ERROR_STOP=1 >"$feed.out" 2>"$feed.err" <<SQL &
BEGIN;
INSERT INTO changes VALUES ('$feed',$delta);
LOCK TABLE catalog IN ACCESS EXCLUSIVE MODE;
UPDATE catalog SET price=price+(SELECT delta FROM changes WHERE feed='$feed') WHERE id=$sku;
COMMIT;
SQL
    echo "$!" >"$feed.pid"
    wait_locked "$feed"
  done
  client shopper "SELECT json_build_object('pid',pg_backend_pid(),'sku',id,'cents',price) FROM catalog WHERE id=$sku"
  client checkout "INSERT INTO orders SELECT '$ref',id,price FROM catalog WHERE id=$sku RETURNING json_build_object('pid',pg_backend_pid(),'ref',ref,'sku',sku,'cents',cents)"
  if test "$label" = origin;then
    # Make the cold-restart control as strong as possible.
    v "CHECKPOINT"
    sync
  fi
  touch ready
  if test "$label" = origin;then sync;fi
}
if test "$action" = origin;then
  umask 077
    mkdir "$dir"
    initdb -D "$PGDATA" --encoding=UTF8 --no-locale -A trust >"$dir/init.log"
    cat >> "$PGDATA/postgresql.conf" <<CFG
listen_addresses=''
unix_socket_directories='$dir'
autovacuum=off
jit=off
max_parallel_workers_per_gather=0
shared_buffers='48MB'
CFG
  cd "$dir"
  pg_ctl start -w -D "$PGDATA" -l "$dir/postgres.log"
  prepare "$@"
  launch origin "$@"
  touch /tmp/boot.origin
  exec sleep infinity
fi
cd "$dir"
case "$action" in
  snapshot)
    wait_file ready 8500
    graph; sockets | tr '\n' ';';echo
    cat prepared.json hidden.json work.ms
    cat /proc/sys/kernel/random/boot_id
    sha256sum checkpoint.bin |cut -d' ' -f1
    stat --format='%s' checkpoint.bin
    cat exported.id imported.count
    v 'select count(*) from changes'
    ;;
  inspect) graph ;;
esac
# The database and all clients below belong to this run.
if test "$action" = try;then
 cancel(){
   local victim=$1
   case "$victim" in reindexer|feed_a|feed_b|checkout|shopper) ;; *) exit 5;;esac
   q -c "SELECT json_build_object('victim',application_name,'pid',pid,'sent',pg_cancel_backend(pid)) FROM pg_stat_activity WHERE application_name='$victim' AND datname=current_database() AND usename=current_user" >>acted
 }
 finished(){
   local i
   for i in {1..80};do
     test "$(v "select count(*) from pg_stat_activity where application_name in ($1)")" = 0 && return
     sleep .025
   done
   exit 6
 }
 release(){
   printf '%s;\n' "$1" >release.tmp;mv release.tmp release.sql
   finished "'reindexer'"
 }
 : > acted
 case "$1" in
   both-*) cancel feed_a;cancel feed_b;finished "'feed_a','feed_b'" ;;
   a-*) cancel feed_a;finished "'feed_a'" ;;
   b-*) cancel feed_b;finished "'feed_b'" ;;
   neither-*) : ;;
   *) exit 5;;
 esac
 graph >interim.json
 validate >visible.json
 case "$1" in
   *-commit) release COMMIT ;;
   *-rollback) release ROLLBACK ;;
   *) exit 5 ;;
 esac
 finished "'feed_a','feed_b','shopper','checkout'"
 echo "ACTIONS"
 cat acted
 echo "STATE"
 cat interim.json visible.json
 graph
 validate
 item=$(cat sku)
 v "SELECT json_build_object('price',(SELECT price FROM catalog WHERE id=$item),'adjustments',(SELECT COALESCE(json_object_agg(feed,delta),'{}'::json) FROM changes),'orders',(SELECT count(*) FROM orders),'cents',(SELECT sum(cents) FROM orders),'columns',ARRAY(SELECT a.attname FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relname='catalog' AND attnum>0 AND NOT attisdropped ORDER BY attnum))"
 for app in shopper checkout feed_a feed_b reindexer;do
   echo "$app"
   cat "$app.out" "$app.err" |head -c 360
   echo
 done
fi
if test "$action" = probe;then
  ref=$(cat ref);sku=$(cat sku)
  v "INSERT INTO orders SELECT '$ref',id,price FROM catalog WHERE id=$sku ON CONFLICT DO NOTHING"
  v "SELECT json_build_object('orders',count(*),'cents',sum(cents),'ref',min(ref),'sku',min(sku)) FROM orders"
  validate
  v "SELECT json_build_object('count',count(*),'sample',min(price)) FROM catalog WHERE id=$sku"
fi

