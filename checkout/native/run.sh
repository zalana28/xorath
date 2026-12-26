#!/usr/bin/env bash
# Only on a fresh, disposable v9 lab with the original postgres/runner/send installed.
set -euo pipefail
cd "$(dirname "$0")/../../postgres/runner"
source ./env
boxd machine cp --region fra ../native/setup.sh "$XR_ID:/tmp/xorath/cr-setup"
./remote "./inner 'set -eu;cd lab/pg;mkdir -p runs;cat >cr-setup;bash cr-setup' <cr-setup"
boxd machine cp --region fra ../../checkout/native/fanout.py "$XR_ID:/tmp/xorath/fanout.py"
./remote "./inner 'cd lab/pg;cat >fanout.py;python3 -B fanout.py' <fanout.py"
./collect
