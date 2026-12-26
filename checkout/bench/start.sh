#!/usr/bin/env bash
# On the operator's machine after the v9.1 private provisioner completes.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
name=$1
[[ $name =~ ^b[1-5]$ ]]
root=$PWD
python3 -B build.py "$XR_TMP/pkg"
cp plan.txt "$XR_TMP/plan.txt"
export COPYFILE_DISABLE=1
cd ../../postgres/runner
source ./env
tar czf "$XR_TMP/pg.tgz" -C "$XR_TMP/pkg" .
boxd machine cp --region fra "$XR_TMP/pg.tgz" "$XR_ID:/tmp/xorath/pg.tgz"
./remote "./inner 'set -eu;cd lab;source ./env;mkdir pg;cd pg;tar xzf -;npm ci --no-audit --no-fund --ignore-scripts;node admin.mjs warm' <pg.tgz"
while read -r group run n seed order;do
  [[ "$group" == "$name" ]] || continue
  [[ $run =~ ^qr[1-5][1-4]$ && $n =~ ^(20000|300000)$ && $seed =~ ^[0-9]+$ && $order =~ ^[a-z,]+$ ]]
  echo "Starting $run $(date -u)"
  rc=0
  ./inner "cd pg;node paired.mjs $run $n $seed all $order" </dev/null > "$XR_TMP/$run.log" 2>&1 || rc=$?
  ./collect </dev/null > "$XR_TMP/$run.transfer"
  if ((rc));then tail -c 500 "$XR_TMP/$run.log";exit "$rc";fi
  grep batch "$XR_TMP/$run.log"
  echo "Saved $run $(date -u)"
done < "$root/plan.txt"
./inner "cd pg;node admin.mjs clear"
