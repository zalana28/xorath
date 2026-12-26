#!/usr/bin/env bash
# Prepare one new disposable Boxd host. Provisioning never creates or deletes a host.
set -euo pipefail
umask 077
export COPYFILE_DISABLE=1
cd "$(dirname "$0")/../.."
: "${XR_ID:?set XR_ID}" "${XR_TMP:?private directory required}"
boxd machine get "$XR_ID" --region fra --json >"$XR_TMP/lab.json"
python3 - "$XR_TMP/lab.json" <<'PY'
import json, os, re, sys
m = json.load(open(sys.argv[1]))
assert m["id"] == os.environ["XR_ID"] and re.fullmatch(r"xorath-v9-[a-f0-9]{10}", m["name"])
assert m["sharing"] == "private" and m["ssh_disabled"] and m["status"] == "running"
assert m["vcpu"] == 8 and m["delete_after"].startswith("in ")
print(m["name"],m["delete_after"])
PY
remote_lab() {
  boxd machine exec "$XR_ID" --region fra --timeout 900 -- bash -lc "set -eu; $1"
}
remote_lab 'test -c /dev/kvm; test ! -e /tmp/xorath; mkdir -m700 /tmp/xorath; docker version --format "{{.Server.Version}}"'
tar -czf "$XR_TMP/infra.tgz" --exclude=node_modules paradox/lab/{launch,prepare,install}.sh immortal/recorder resurrection/lab/host.sh
boxd machine cp --region fra "$XR_TMP/infra.tgz" "$XR_ID:/tmp/xorath/infra.tgz"
remote_lab 'cd /tmp/xorath; tar xzf infra.tgz; bash resurrection/lab/host.sh'
