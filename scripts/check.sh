#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset VIRTAX_API VIRTAX_API_KEY FORKLINE_ALLOW_VIRTAX FORKLINE_RUNNER FORKLINE_RUNNER_SHA256
npm run typecheck
npm run initcheck
npm test
npm run qa
python3 scripts/check-tamper.py
npm run replay -- evidence/qa/virtax-random.json
bash scripts/stack.sh npm run doctor
