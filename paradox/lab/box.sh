#!/usr/bin/env bash
set -euo pipefail
: "${PX_A:?set PX_A}" "${PX_B:?set PX_B}" "${PX_C:?set PX_C}"
export W="${PX_TEMP:?set a private preparation directory}"
n=$1;shift
case "$n" in a) id=$PX_A;; b) id=$PX_B;; c) id=$PX_C;; *) exit 1;; esac
if [[ "$0" = */put ]];then
 exec boxd machine cp --region fra "$1" "$id:/tmp/px/$2"
fi
exec boxd machine exec "$id" --region fra --timeout 1200 -- bash -lc "set -e; cd /tmp/px; $*"
