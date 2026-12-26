#!/usr/bin/env bash
# Safe argument vocabulary passed through the two shells.
set -euo pipefail
: "${XR_ID:?}" "${XR_TMP:?}"
python3 - "$XR_TMP/lab.json" <<'PY'
import json, os, sys
assert json.load(open(sys.argv[1]))["id"] == os.environ["XR_ID"]
PY
for arg in "$@";do [[ "$arg" =~ ^[a-z0-9-]+$ ]];done
entry=run.mjs
if [[ "$1" == watch ]]; then entry=watch.mjs; shift; fi
if [[ "$1" == blackout ]]; then entry=blackout.mjs;shift;fi
boxd machine exec "$XR_ID" --region fra --timeout 800 -- bash -lc "cd /tmp/xorath && ./inner 'set -eu;cd lab;source ./env;cd resurrection;node $entry $*'"
