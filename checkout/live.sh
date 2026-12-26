#!/usr/bin/env bash
# On a NEW private machine prepared with resurrection/lab/provision.sh.
# This script never creates or removes an outer Boxd host.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
: "${XR_TMP:?Set XR_TMP to your absolute operator directory}"
[[ $XR_TMP == /* ]]
count=${1:-1}
[[ $count == 1 || $count == 8 ]] || exit 2
(
  cd postgres/runner
  source ./env
  boxd machine get "$XR_ID" --region fra --json > "$XR_TMP/check-host.json"
  python3 - "$XR_TMP" <<'PY'
import json,sys
from pathlib import Path
folder=Path(sys.argv[1])
m=json.loads((folder/'check-host.json').read_text())
old=json.loads((folder/'lab.json').read_text())
if not (m['id']==old['id'] and m['name']==old['name'] and m['status']=='running'
    and m['sharing']=='private' and m['ssh_disabled'] and m['delete_after'].startswith('in ')):
    raise SystemExit('Expected a running private timed lab')
print('Lab expiry',m['delete_after'])
PY
  ./inner 'test ! -e pg'
  ./send
  ./inner 'cd pg;node admin.mjs warm'
)
bash checkout/install.sh
run_inner() { (cd postgres/runner; ./inner "cd pg/promo;$1"); }
run_inner 'node deck.mjs'
for ((i=1;i<=count;i++));do
  mode=$(python3 - "$XR_TMP" <<'PY'
import sys,json
from pathlib import Path
last=Path(sys.argv[1])/'copied'
logs=[] if not last.exists() else list((Path(last.read_text().strip())/'runs').glob('qprod*/final.json'))
reasons=[json.loads(f.read_text())['state']['reason'] for f in logs]
print('drill' if 'sold' not in reasons else 'drift' if 'drift' not in reasons else 'loss' if reasons.count('sold')<2 else 'normal')
PY
)
  rc=0
  run_inner "node run.mjs qprod$i $((i-1)) $mode" || rc=$?
  bash checkout/collect.sh
  if ((rc));then exit "$rc";fi
done
run_inner 'cat deck.json' > "$XR_TMP/deck.json"
PYTHONPATH=checkout python3 -B - "$XR_TMP" "$count" <<'PY'
import sys
from pathlib import Path
from audit import check_case
tmp=Path(sys.argv[1])
data=Path((tmp/'copied').read_text().strip())/'runs'
for i in range(1,int(sys.argv[2])+1):
    print(check_case(data/f'qprod{i}',tmp/'deck.json'))
print('Saved and verified',data)
PY
(cd postgres/runner; ./inner 'cd pg;node admin.mjs clear')
