#!/usr/bin/env bash
set -euo pipefail
umask 077
export COPYFILE_DISABLE=1
cd "$(dirname "$0")/.."
: "${XR_ID:?}" "${XR_TMP:?}"
python3 - "$XR_TMP/lab.json" <<'PY'
import json, os, sys
assert json.load(open(sys.argv[1]))["id"] == os.environ["XR_ID"]
PY
tar -czf "$XR_TMP/code.tgz" *.mjs *.py package*.json tests/choices.test.mjs tests/guard.test.mjs tests/test_cut.py tests/test_guest.py
boxd machine cp --region fra "$XR_TMP/code.tgz" "$XR_ID:/tmp/xorath/code.tgz"
boxd machine exec "$XR_ID" --region fra --timeout 180 -- bash -lc 'set -eu;cd /tmp/xorath; ./inner "set -eu;cd lab;source ./env;mkdir -p resurrection; cd resurrection;tar xzf -;npm ci --ignore-scripts --no-audit --no-fund; node --test tests/*.test.mjs;python3 -B -m unittest discover -s tests;node etcd-check.mjs" <code.tgz'
