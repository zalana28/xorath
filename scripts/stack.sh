#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
umask 077
dir="$PWD/.runtime"
mkdir -p "$dir"
if ! test -f "$dir/local.env"; then
  printf 'export PGPASSWORD=%s\nexport REDIS_PASS=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" > "$dir/local.env"
fi
source "$dir/local.env"
export PGHOST=127.0.0.1 PGPORT=54387 PGUSER=forkline PGDATABASE=postgres REDIS_PORT=6387
if [[ ! -f "$dir/db/PG_VERSION" ]];then
 printf '%s\n' "$PGPASSWORD" > "$dir/pw"
 initdb -D "$dir/db" -A scram-sha-256 --pwfile="$dir/pw" --username=forkline --locale=C -E UTF8 >"$dir/init.log"
 rm "$dir/pw"
fi
pg_ctl -D "$dir/db" status >/dev/null 2>&1 || pg_ctl -D "$dir/db" -l "$dir/pg.log" -o "-h 127.0.0.1 -k /tmp -p $PGPORT" start
psql -X -v ON_ERROR_STOP=1 -c 'select 1' >/dev/null
if ! test -s "$dir/redis.pid" || ! kill -0 "$(cat "$dir/redis.pid")" 2>/dev/null;then
 cat > "$dir/redis.conf" <<CONF
bind 127.0.0.1
port $REDIS_PORT
dir "$dir"
pidfile "$dir/redis.pid"
logfile "$dir/redis.log"
requirepass $REDIS_PASS
daemonize yes
appendonly yes
maxmemory-policy noeviction
CONF
 if [[ -z "${REDIS_BIN:-}" && -x "$dir/redis-server" ]];then REDIS_BIN="$dir/redis-server";fi
 "${REDIS_BIN:-redis-server}" "$dir/redis.conf"
fi
if [[ "$#" -gt 0 ]];then exec "$@";else exec npm start;fi
