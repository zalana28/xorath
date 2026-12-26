#!/usr/bin/env bash
# Add the v10 film to Pages without changing the archived v9.3 player or its files.
set -euo pipefail
cd "$(dirname "$0")/.."
site=${1:-_site}
test -f "$site/checkout/watch/index.html"
test ! -e "$site/continuum"
mkdir -p "$site/continuum/watch"
cp jury/continuum/{poster.jpg,demo.mp4,demo.webm,en.vtt} "$site/continuum/"
cp jury/continuum/watch.html "$site/continuum/watch/index.html"
python3 -B - "$site/index.html" <<'PY'
from pathlib import Path
import sys

page = Path(sys.argv[1])
source = page.read_text()
anchor = "Kill the controller five times and watch the receipt."
if source.count(anchor) != 1:
    raise SystemExit("Check the archived replay intro before adding the film link")
link = '<a href="./continuum/watch/">Watch v10 →</a>'
page.write_text(source.replace(anchor, anchor + " " + link))
PY
