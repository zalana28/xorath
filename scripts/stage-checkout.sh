#!/usr/bin/env bash
# Stage only after testing the historical PostgreSQL front page.
set -euo pipefail
cd "$(dirname "$0")/.."
site=${1:-_site}
cmp postgres/index.html "$site/index.html"
test ! -e "$site/checkout"
test ! -e "$site/postgres/index.html"
mkdir -p "$site/checkout/watch"
mv "$site/index.html" "$site/postgres/index.html"
# Keep the old film's return link within its own release.
python3 -B - "$site/postgres/watch/index.html" <<'PY'
import sys
from pathlib import Path
watch=Path(sys.argv[1])
s=watch.read_text()
assert s.count('href="../../"')==1
watch.write_text(s.replace('href="../../"','href="../"'))
PY
python3 -B jury/checkout/build.py "$site/index.html"
cp jury/checkout/{poster.jpg,demo.mp4,demo.webm,en.vtt} "$site/checkout/"
cp jury/checkout/watch.html "$site/checkout/watch/index.html"
