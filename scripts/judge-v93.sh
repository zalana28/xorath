#!/usr/bin/env bash
# Offline evidence replay, standard library only.
set -euo pipefail
cd "$(dirname "$0")/.."
for script in checkout/*.sh checkout/*/*.sh; do bash -n "$script"; done
for script in checkout/src/*.mjs checkout/bench/*.mjs; do node --check "$script"; done
python3 -B checkout/inventory.py
python3 -B checkout/bench/report.py
python3 -B checkout/native/series.py
python3 -B checkout/prior.py
python3 -B checkout/baseline.py
python3 -B checkout/results.py
node checkout/verify-selector.mjs
(cd checkout;python3 -B -m unittest -v test_audit)
