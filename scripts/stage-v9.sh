#!/usr/bin/env bash
# Add a self-contained replay to an existing Pages staging tree.
set -euo pipefail
cd "$(dirname "$0")/.."
target="${1:-_site}/v9"
test ! -e "$target"
mkdir -p "$target"
node resurrection/export.mjs "$target/index.html"
cmp "$target/index.html" resurrection/index.html
cp resurrection/{demo.mp4,decision.png} "$target/"
