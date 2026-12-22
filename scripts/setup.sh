#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# -gt 1 || (${1:-} != "" && ${1:-} != --check) ]]; then echo "Usage: npm run setup [-- --check]" >&2; exit 2; fi
if [[ $(id -u) = 0 ]]; then echo "Use a regular account for PostgreSQL" >&2; exit 1; fi
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
if [[ -z ${REDIS_BIN:-} && -x .runtime/redis-server ]]; then export REDIS_BIN="$PWD/.runtime/redis-server"; fi
for tool in node npm c++ openssl pg_ctl psql initdb "${REDIS_BIN:-redis-server}" python3; do
 command -v "$tool" >/dev/null || { echo "Missing $tool. See docs/OPERATIONS.md" >&2; exit 1; }
done
node -e 'if(+process.versions.node.split(".")[0]<24) throw Error("Use Node 24 or newer")'
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) and __debug__ else "Use Python 3.11+ without -O")'
unset VIRTAX_API VIRTAX_API_KEY FORKLINE_ALLOW_VIRTAX FORKLINE_RUNNER FORKLINE_RUNNER_SHA256
export NEXT_TELEMETRY_DISABLED=1
npm ci --no-fund --no-audit
npm run build
if [[ ${1:-} = --check ]]; then exec npm run check; fi
bash scripts/stack.sh npm run doctor
exec bash scripts/stack.sh node --import tsx src/server.ts
