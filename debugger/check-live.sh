#!/usr/bin/env bash
# Run from debugger/ in an isolated Virtax lab. Use a new output directory.
set -euo pipefail
umask 077
out=${1:?output directory required}
mkdir "$out"
private=$(mktemp -d)
trap 'rm -f "$private/sign.pem"; rmdir "$private"' EXIT
node cli.mjs keygen --key "$private/sign.pem" --public "$out/issuer.pem"
sign=(--backend virtax --key "$private/sign.pem")
node cli.mjs demo "${sign[@]}" --out "$out/demo.json"
check=(--proof "$out/demo.json" --public "$out/issuer.pem")
node cli.mjs verify "${check[@]}"
node cli.mjs investigate "${check[@]}" >"$out/first.json"
node cli.mjs compare "${check[@]}" >"$out/diff.json"
node --input-type=module - "$out" <<'JS'
import assert from 'node:assert/strict'
import {read} from './engine.mjs'
const load=f=>JSON.parse(read(process.argv[2]+'/'+f+'.json'))
const {first}=load('first')
assert.equal(first.record,4)
assert.deepEqual(first.changes.map(c=>c.path),['/files/ledger.json','/logs/0/tax','/output/total','/state/tax'])
assert.equal(first.changes[2].before,2139)
assert.equal(first.changes[2].after,2138)
assert.deepEqual(load('diff').diff.map(x=>x.record),[4,5])
JS
args=(run "${sign[@]}" --input example/orders.jsonl --checkpoint 0 --baseline example/baseline.mjs)
node cli.mjs "${args[@]}" --candidate example/baseline.mjs --out "$out/equal.json"
node cli.mjs investigate --proof "$out/equal.json" --public "$out/issuer.pem" | grep -F '"first": null'
echo 'export function step(){throw Error("intentional fault")}' >"$out/fault.mjs"
if node cli.mjs "${args[@]}" --candidate "$out/fault.mjs" --out "$out/invalid.json" 2>"$out/failure.log"; then exit 1; fi
grep -F 'intentional fault' "$out/failure.log"
grep -F 'Inventory empty' "$out/failure.log"
test ! -e "$out/invalid.json"
echo 'PASS live divergence, identical control, failure cleanup'
