#!/usr/bin/env bash
# Private operator copy, append-only version directories. No lab credentials leave the host.
set -euo pipefail
umask 077
: "${XR_ID:?}" "${XR_TMP:?}"
name=$1
[[ "$name" =~ ^[a-z][a-z0-9-]{0,40}$ ]]
python3 - "$XR_TMP/lab.json" <<'PY'
import json, os, sys
assert json.load(open(sys.argv[1]))["id"] == os.environ["XR_ID"]
PY
out=$(mktemp -d "$XR_TMP/$name.XXXXXXXX")
boxd machine exec "$XR_ID" --region fra --timeout 90 -- bash -lc "set -eu;cd /tmp/xorath;./inner 'cd lab/resurrection/runs && tar czf - $name' >$name.tgz;sha256sum $name.tgz" >"$out/sha256"
boxd machine cp --region fra "$XR_ID:/tmp/xorath/$name.tgz" "$out/$name.tgz"
(cd "$out";shasum -a 256 --check sha256;tar xzf "$name.tgz";ls "$name")
echo "$out"
