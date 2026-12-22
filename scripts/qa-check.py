"""Refuse a release with missing host observations. Receipts are unsigned."""
import hashlib
import json
import csv
import subprocess
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit('Run without -O')
root = Path(__file__).resolve().parent.parent
qa = root / 'evidence' / 'qa'
host = (qa / 'host.txt').read_text()
rows = [json.loads(line) for line in host.splitlines() if line.startswith('{')]
events = {row['what']: row for row in rows}
inventory = (qa / 'inventory.txt').read_text()
release = (qa / 'final.txt').read_text()
for item in ['ℹ pass 16', 'ℹ fail 0', 'PASS concurrent initialization', 'PASS changed trial',
             'PASS changed answer', 'PASS desktop', 'PASS access control', 'benchmark-verified-repeat']:
    assert item in release, item
assert release.count('Matched saved trace') == 4
source,lock = (hashlib.sha256((root / p).read_bytes()).hexdigest()
               for p in ['native/engine.cpp','evidence/release/v3.0.lock'])
assert source in inventory and lock in inventory
build = (qa / 'build.txt').read_text()
assert '--network=none' in build and source in build
for path in qa.glob('virtax-*.json'):
    if path.stem.endswith('-pilot'):
        continue
    proof = json.loads(path.read_text())['record']
    assert proof['controller']['runnerSource'] == source
    assert proof['controller']['lock'] == lock
    binary, = (e['binary'] for e in proof['events'] if e['what']=='Runner loaded')
    assert binary in inventory and binary in build
    forks = [e for e in proof['events'] if e['what']=='Fork ready']
    assert all(e['schema']=='txn-v1/agg-v1' for e in forks)
    if proof['result']['kind']=='challenge':
        prefix = proof['result']['checkpoint']['checksum']
        assert len(forks)==5 and all(e['partial']==prefix for e in forks[1:])
    else:
        assert len({e['marker'] for e in forks})==1
        assert len(forks)==len(proof['result']['runs'])
        assert len({r['id'] for r in proof['result']['g2']})==len(proof['result']['g2'])
for token in ['virtax_host', 'kvm','worker-0','ingress-0','ctl-0','No machines.', 'No disks.', 'No points.', 'No networks.']:
    assert token in inventory, token
assert events['T02']['sentinelIsolated']
assert events['T03']['same'] and events['T03']['allowed']
assert all(not events['T03'][key] for key in ['other', 'reverse', 'denied'])
assert len(set(events['T07']['attempts'])) == 2 and events['T07']['overlap'] == 0
assert events['T08']['read'] == events['T08']['cancel'] == 404
assert events['T08']['invalidEdits'] == [422, 422]
assert events['T08']['projectInjection'] == 422
assert events['Double cancellation']['afterRestart'] == [0]*4
assert any(events['Abrupt exit']['stranded'])
assert events['T09']['afterRestart'] == [0]*4
assert all(r['cost'] == r['settled'] for r in events['T09']['ledger'])
assert len({r['label'] for r in rows if r['what']=='Fixture'}) == 8
assert events['T12']['valid'] == 24 and events['T12']['invalid'] == 10
assert events['T12']['corruptBinaryRejected']
assert events['T14']['schemaMismatchRejected'] and events['T14']['shiftRejected'] == 2
assert events['Expired Point refused']['point'] == events['T14']['removed']
assert events['T15']['unchanged'] == [0]*4
assert events['T17']['suppressed'] and not events['T17']['started']
assert events['T17']['recovered']== '2b448c3379502921e1156e2d6cbb2afb8882b6c6db51e06b9e11d18ed65da3c3'
assert events['T07']['retries']==1 and events['Runner timeout']['attempt']==1
assert events['T02']['distinctDisks']
assert events['Point unavailable']['reason']=='no-such-point'
assert events['Recorder confirmation refused']['code']=='no-such-service'
assert 'ℹ pass 16' in host.split('=== quality2')[-1]
for token in ['PASS concurrent initialization', 'ℹ fail 0','T11 rejects','T04 rejects','T15 overrun','Matched saved trace']:
    assert token in host, token
for source in ['custom','random']:
    x=json.loads((qa / f'virtax-{source}.json').read_text())['record']
    assert x['id'] in (qa / 'live.txt').read_text()
    assert sum(e.get('partial')==x['result']['checkpoint']['checksum'] for e in x['events'])==4
    assert len(x['result']['answers']['steps'])<=19
for index,delta in [(500000,-1),(999999,1)]:
    data=json.loads((qa / f'virtax-{index}.json').read_text())['record']
    answers=data['result']['answers']
    assert (answers['index'],answers['delta'])==(index,delta) and len(answers['steps'])<=19
    assert data['controller']['runnerSource'] in inventory
assert 'PASS desktop'  in (qa / 'browser.txt').read_text()
assert (qa/'usage.json').is_file()
for suffix in ['pilot','731042','220127','verified','verified-repeat']:
    proof=json.loads((qa / f'virtax-benchmark-{suffix}.json').read_text())['record']
    if suffix!='pilot':
        assert proof['controller']['runnerSource'] in inventory
    if suffix.startswith('verified'):
        assert proof['result']['seed']==(731042 if suffix=='verified' else 220127)
        assert proof['result']['inputPolicy']=='sha256-before-trial'
        assert len(proof['result']['pairs'])==5
with (qa/'ledger.csv').open() as f:
    ledger, = csv.DictReader(f)
with (qa/'allocations.csv').open() as f:
    holds = list(csv.DictReader(f))
assert ledger['account'] == 'virtax'
assert len(holds) == len({r['id'] for r in holds}) >= 4
assert all(int(r['cost']) == int(r['reserved']) and 0 <= int(r['settled']) <= int(r['cost']) for r in holds)
assert int(ledger['held']) == 0 and sum(int(r['settled']) for r in holds) == int(ledger['spent']) <= int(ledger['cap'])
print(f"Internal reservations reconciled · {len(holds)} jobs · no outstanding holds")
subprocess.run([sys.executable,str(root/'scripts/audit.py')],check=True)
print('PASS release evidence checks. See docs/RESULTS.md for interpretation and limits.')
