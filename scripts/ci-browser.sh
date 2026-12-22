#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset VIRTAX_API VIRTAX_API_KEY FORKLINE_ALLOW_VIRTAX
export PORT=4329
bash scripts/stack.sh node --import tsx src/server.ts &
server=$!
trap 'kill -TERM "$server" 2>/dev/null || true; wait "$server" || true' EXIT
for i in {1..60}; do
  kill -0 "$server"
  if curl -fs "http://127.0.0.1:$PORT/api/status" >/dev/null; then
    npm run browser
    exit 0
  fi
  sleep 1
done
echo "Local controller failed to start" >&2
exit 1
