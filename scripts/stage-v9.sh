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
mkdir "$target/watch"
cp jury/resurrection/watch.html "$target/watch/index.html"
cp jury/resurrection/demo.webm "$target/"
node scripts/recovery-page.mjs "$target/recovery"
mkdir "$target/recovery/watch"
cp jury/recovery/{poster.jpg,demo.mp4,demo.webm,en.vtt} "$target/recovery/"
cp jury/recovery/watch.html "$target/recovery/watch/index.html"
