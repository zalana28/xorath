#!/usr/bin/env bash
# Run from a clean checkout after installing the root Playwright dependency.
set -euo pipefail
cd "$(dirname "$0")/.."
test ! -e _site || { echo "Choose a clean checkout without _site" >&2; exit 1; }
mkdir -p _site/{forkline,immortal,watch,video,phoenix,multiverse,last-writer,paradox,replay}
cp demo/index.html _site/forkline/
cp demo/video/{index.html,poster.jpg,forkline.mp4} _site/video/
cp jury/{index.html,preview.png,last-writer.mp4} immortal/{font.css,OFL.txt} _site/watch/
cp immortal/immortal.mp4 _site/
(
  cd immortal
  npm ci --omit=optional --ignore-scripts
  npm test
  node verify.mjs
  node export.mjs ../_site/immortal/index.html
)
node immortal/browser.cjs _site/immortal/index.html
(
  cd last-writer
  node --test *.test.mjs
  node verify.mjs
  python3 independent.py
  node export.mjs ../_site/last-writer/index.html
)
(
  cd phoenix
  npm ci --omit=optional --ignore-scripts
  node verify.mjs
  node export.mjs ../_site/phoenix/index.html
)
(
  cd multiverse
  npm ci --ignore-scripts
  node cli.mjs verify evidence
  node cli.mjs export evidence ../_site/multiverse/index.html
)
# Only add navigation to web copies. The signed engines and offline exports stay unchanged.
node paradox/judge.mjs --replay _site/replay/index.html
node scripts/paradox-pages.mjs
node scripts/pages-nav.mjs
node last-writer/browser.cjs _site/last-writer/index.html
node scripts/paradox-browser.cjs _site
bash scripts/stage-v9.sh
node scripts/publish-v9.mjs _site
node scripts/check-published.cjs _site
node scripts/recovery-browser.cjs _site
bash scripts/judge-v92.sh
bash scripts/stage-postgres.sh _site
XR_CHROMIUM_ONLY=1 node postgres/viewer/check.cjs _site/index.html 6 final
node scripts/postgres-browser.cjs _site
bash scripts/judge-v93.sh
bash scripts/stage-checkout.sh _site
node scripts/checkout-browser.cjs _site
bash scripts/judge-v10.sh
bash scripts/stage-continuum.sh _site
node scripts/continuum-browser.cjs _site
