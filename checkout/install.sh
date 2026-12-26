#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../postgres/runner"
source ./env
export COPYFILE_DISABLE=1
tar czf "$XR_TMP/promo.tgz" -C "$PWD/../../checkout/src" . -C "$PWD/../../resurrection" journal.mjs
boxd machine cp --region fra "$XR_TMP/promo.tgz" "$XR_ID:/tmp/xorath/promo.tgz"
./remote "./inner 'set -eu;cd lab/pg; mkdir -p promo; cd promo;tar xzf -;cp ../lab.mjs .;mkdir -p runs' <promo.tgz"
