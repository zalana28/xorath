#!/usr/bin/env bash
# Verify the public PostgreSQL experiment without contacting a cloud service.
set -euo pipefail
cd "$(dirname "$0")/../postgres"
test -s SHA256SUMS
python3 -B verify.py evidence
python3 -B check_table.py
node check-rule.mjs evidence
python3 -B -m unittest -v test_verify
page=$(mktemp "${TMPDIR:-/tmp}/xorath-92.XXXXXXXX")
trap 'unlink "$page"' EXIT
python3 -B viewer/build.py evidence "$page"
cmp "$page" index.html
echo 'PASS · PostgreSQL replay matches the audited records byte for byte.'
