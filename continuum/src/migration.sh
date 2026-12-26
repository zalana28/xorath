#!/usr/bin/env bash
# Second recipe, one private PG17 guest. The client's open batch crosses the cut.
set -euo pipefail
umask 077
export PATH="/usr/lib/postgresql/17/bin:$PATH"
export PGHOST=/var/lib/postgresql/price_v2 PGDATABASE=postgres PGUSER=postgres PGAPPNAME=migration_audit
export PGDATA="$PGHOST/data"
sql(){ psql -XqtA -v ON_ERROR_STOP=1 "$@"; }
if [[ $1 == init ]]; then
  mkdir "$PGHOST"
  cd "$PGHOST"
  initdb -D "$PGDATA" --encoding=UTF8 --no-locale -A trust >init.log
  cat >>"$PGDATA/postgresql.conf" <<CFG
listen_addresses=''
unix_socket_directories='$PGHOST'
autovacuum=off
jit=off
shared_buffers='32MB'
CFG
  pg_ctl start -w -D "$PGDATA" -l server.log >boot.log
  sql <<'SQL'
CREATE TABLE price(id integer PRIMARY KEY, amount integer NOT NULL);
CREATE TABLE journal(id integer PRIMARY KEY, raw integer NOT NULL);
INSERT INTO price SELECT i,(i-10001)*17 FROM generate_series(1,19999) AS g(i);
INSERT INTO journal SELECT id,amount FROM price;
SQL
  PGAPPNAME=price_batch sql >batch.out 2>batch.err <<'SQL' &
BEGIN;
INSERT INTO price VALUES (20000,169983);
INSERT INTO journal VALUES (20000,169983);
\! touch held; for n in $(seq 1 1800); do if test -f release; then break; fi; sleep .1; done
COMMIT;
SQL
  client=$!
  wait "$client"
  touch done
  exit 0
fi
cd "$PGHOST"
case "$1" in
  snapshot)
    sql <<'SQL'
SELECT json_build_object('cluster',(SELECT system_identifier::text FROM pg_control_system()),
 'start',pg_postmaster_start_time(),'engine',version(),'pid',a.pid,'xid',a.backend_xid,
 'txn',a.xact_start,'state',a.state,'mode',l.mode,'granted',l.granted,
 'visible',(SELECT count(*) FROM price),'logRows',(SELECT count(*) FROM journal),
 'lastVisible',EXISTS(SELECT FROM price WHERE id=20000))
 FROM pg_stat_activity a JOIN pg_locks l ON a.pid=l.pid
 WHERE a.application_name='price_batch' AND l.locktype='relation'
 AND l.relation='price'::regclass AND l.mode='RowExclusiveLock';
SQL
    ;;
  apply)
    case "$2" in
      exact) expr='amount::numeric / 100';;
      truncate) expr='amount / 100';;
      scale) expr='amount::numeric / 1000';;
      *) exit 3;;
    esac
    test -f held && test ! -f release
    touch release
    for _ in {1..200}; do if test -f done; then break; fi; sleep .05; done
    test -f done || { tail batch.err >&2; exit 4; }
    sql -c "ALTER TABLE price ALTER COLUMN amount TYPE numeric(12,2) USING ($expr)"
    ;;
  inspect) ;;
  *) exit 2;;
esac
if [[ $1 != snapshot ]]; then
  sql <<'SQL'
SELECT json_build_object(
 'format',(SELECT format_type(atttypid,atttypmod) FROM pg_attribute
   WHERE attrelid='price'::regclass AND attname='amount'),
 'rows',count(p.id),'expected',count(j.id),'missing',count(*) FILTER(WHERE p.id IS NULL OR j.id IS NULL),
 'mismatches',count(*) FILTER(WHERE (p.amount*100) IS DISTINCT FROM j.raw),
 'sourceCents',sum(j.raw),'migratedCents',sum(p.amount*100)::bigint,
 'writer',(SELECT xmin::text FROM journal WHERE id=20000),
 'lastCents',max(p.amount*100) FILTER(WHERE p.id=20000),
 'bounds',json_build_array(min(p.id),max(p.id)),
 'invalidSource',count(*) FILTER(WHERE j.raw IS DISTINCT FROM (j.id-10001)*17))
FROM price p FULL JOIN journal j USING(id);
SQL
fi
