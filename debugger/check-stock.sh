#!/usr/bin/env bash
set -euo pipefail
umask 077
out=${1:?output directory required}
mkdir "$out"
private=$(mktemp -d)
trap 'rm -f "$private/sign.pem"; rmdir "$private"' EXIT
node example/stock.mjs "$out"
node cli.mjs keygen --key "$private/sign.pem" --public "$out/issuer.pem"
node cli.mjs run --backend virtax --checkpoint 500 --input "$out/stock.jsonl" \
  --baseline "$out/current.mjs" --candidate "$out/proposed.mjs" \
  --key "$private/sign.pem" --out "$out/stock.json"
node cli.mjs investigate --proof "$out/stock.json" --public "$out/issuer.pem" > "$out/report.json"
node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import {read} from './engine.mjs'
const {first,changed}=JSON.parse(read(process.argv[2]+'/report.json'))
assert.equal(first.record,777)
assert.equal(changed,224)
assert.deepEqual(first.changes.find(x=>x.path==='/output'),{path:'/output',before:true,after:false})
JS
