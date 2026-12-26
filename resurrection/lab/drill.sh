#!/usr/bin/env bash
# One disposable machine. The provider TTL is a final limit even if this terminal disappears.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ "${1-}" == "--new-private-lab" ]] || { echo "Costs money. Use bash lab/drill.sh --new-private-lab to create one 8 vCPU lab for up to 90 minutes." >&2; exit 2; }
export XR_TMP="$(mktemp -d "${TMPDIR:-/tmp}/xorath.XXXXXXXX")"
echo "Private evidence directory $XR_TMP"
name="xorath-v9-$(openssl rand -hex 5)"
boxd machine list --region all --json > "$XR_TMP/before.json"
boxd new "$name" --region fra --vcpu 8 --networks "${name}priv" --no-ssh --delete-after 90m --auto-suspend-timeout 0 --auto-hibernate-timeout 0 --json > "$XR_TMP/machine.json"
XR_ID=$(python3 - "$XR_TMP/machine.json" "$name" <<'PY'
import json,sys
m=json.load(open(sys.argv[1]))
assert m["name"]==sys.argv[2] and m["id"]
print(m["id"])
PY
)
export XR_ID
remote_drill() {
  boxd machine exec "$XR_ID" --region fra --timeout 2200 -- bash -lc "set -eu;cd /tmp/xorath;$1"
}
collect_drill() {
  remote_drill "set -o pipefail;./inner 'cd lab/resurrection;tar czf - --exclude=*-etcd --exclude=*.tmp runs' >export.tgz;sha256sum export.tgz" >"$XR_TMP/export.sha256" || return 1
  boxd machine cp --region fra "$XR_ID:/tmp/xorath/export.tgz" "$XR_TMP/export.tgz" || return 1
  (cd "$XR_TMP" && shasum -a 256 -c export.sha256 && tar xzf export.tgz)
}
close_lab() {
  local rc=$?
  trap - EXIT
  if [[ ! -e "$XR_TMP/collected" ]]; then
    collect_drill || { echo "No verified copy. Keeping the original TTL for recovery. See $XR_TMP" >&2; exit 1; }
  fi
  boxd machine get "$XR_ID" --region fra --json > "$XR_TMP/final-machine.json"
  python3 - "$XR_TMP" "$name" "$XR_ID" <<'PY'
from pathlib import Path
import json,sys
read=lambda f:json.loads((Path(sys.argv[1])/f).read_bytes())
m=read("final-machine.json")
assert m["id"]==sys.argv[3]==read("machine.json")["id"]
assert m["name"]==sys.argv[2]==read("machine.json")["name"]
assert m["sharing"]=="private" and m["ssh_disabled"] and m["delete_after"]
assert not any(x["name"]==m["name"] for x in read("before.json"))
PY
  boxd machine remove "$XR_ID" --region fra --confirm --json > "$XR_TMP/deleted.json"
  echo "Lab removed. Local evidence in $XR_TMP/runs"
  exit "$rc"
}
trap close_lab EXIT
bash lab/provision.sh
bash lab/send.sh
remote_drill 'tar czf - etcd | ./inner "cd lab;tar xzf -; chmod +x etcd"'
remote_drill "./inner 'set -eu;cd lab;source ./env;cd resurrection;node warm.mjs;node campaign.mjs winter;node warm.mjs clear;cd ..;for t in machine port point network disk; do ./vx \"\$t\" list;done'" >"$XR_TMP/campaign.log"
collect_drill
touch "$XR_TMP/collected"
python3 -B verify_drills.py "$XR_TMP/runs"
tail -5 "$XR_TMP/campaign.log"
test "$(tail -5 "$XR_TMP/campaign.log" | grep -c '^No ')" = 5
