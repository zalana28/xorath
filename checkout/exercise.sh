#!/usr/bin/env bash
set -euo pipefail
# Run after a benchmark, once the original checkout package and env exist.
cd "$(dirname "$0")/.."
bash checkout/install.sh
python3 -B checkout/workload.py "$XR_TMP/cpu.sh"
cd postgres/runner
source ./env
boxd machine cp --region fra "$XR_TMP/cpu.sh" "$XR_ID:/tmp/xorath/cpu.sh"
./remote "./inner 'set -eu;cd lab;source ./env;cd pg/promo;cat >xq.sh;node deck.mjs' <cpu.sh" || {
  bash ../../checkout/collect.sh
  exit 1
}
for i in 1 2 3;do
  ./inner "cd pg/promo;node run.mjs qcpu$i $((i-1)) normal" || { bash ../../checkout/collect.sh; exit 1; }
  bash ../../checkout/collect.sh
done
./inner 'cd pg/promo;cat deck.json' > "$XR_TMP/cpu-deck.json"
bash ../../checkout/collect.sh
