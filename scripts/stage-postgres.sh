#!/usr/bin/env bash
# Install the new front page only after the historical exports have been tested.
set -euo pipefail
cd "$(dirname "$0")/.."
site=${1:-_site}
test -s "$site/v9/recovery/index.html"
test -s "$site/v8/index.html"
test -s "$site/font.css"
test ! -e "$site/postgres"
mkdir -p "$site/postgres/watch"
cp jury/postgres/{poster.jpg,demo.mp4,demo.webm,en.vtt} "$site/postgres/"
cp jury/postgres/watch.html "$site/postgres/watch/index.html"
cp postgres/index.html "$site/index.html"
