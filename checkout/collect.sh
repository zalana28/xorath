#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../postgres/runner"
source ./env
dst=$(mktemp -d "$XR_TMP/copy.XXXXXXXX")
./remote "./inner 'set -eu;cd lab/pg/promo;tar czf - runs' >promo-log.tgz;sha256sum promo-log.tgz" > "$dst/sha"
boxd machine cp --region fra "$XR_ID:/tmp/xorath/promo-log.tgz" "$dst/promo-log.tgz"
(cd "$dst" && shasum -a 256 -c sha && tar xzf promo-log.tgz)
echo "$dst" > "$XR_TMP/copied"
