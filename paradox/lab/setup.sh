#!/usr/bin/env bash
# Only fresh, named, disposable hosts. Does not create or delete a Boxd machine.
set -euo pipefail
export COPYFILE_DISABLE=1
umask 077
cd "$(dirname "$0")/.."
test "${1:-}" = --prepare-empty-lab || { echo 'See LAB.md before provisioning.';exit 1; }
node --input-type=module -e "import {machines} from './live.mjs';machines()"
export W="$(mktemp -d)" PX_TEMP=""
export PX_TEMP="$W"
echo "Keep this directory private until the hosts expire: $W"
for file in on put; do cp lab/box.sh "$W/$file";chmod 700 "$W/$file";done
for role in a b c;do
 case "$role" in a) id=$PX_A;; b) id=$PX_B;; c) id=$PX_C;; esac
 boxd machine exec "$id" --region fra -- bash -lc 'set -e; test -c /dev/kvm; test ! -e /tmp/xorath; mkdir -m700 /tmp/px; ip -brief address' >"$W/$role.log"
done
bash lab/quorum.sh
bash lab/prepare-workers.sh
