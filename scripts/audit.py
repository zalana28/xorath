"""Offline audit of challenge answers, trial order, ranks, spend and decisions."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
from statistics import median

if not __debug__:
    raise SystemExit('Run Python without -O')

ROOT = Path(__file__).resolve().parent.parent / 'evidence'
parser = argparse.ArgumentParser()
parser.add_argument('--root', type=Path, default=ROOT)
parser.add_argument('--export', action='store_true', help='Materialize CSV from archived JSON')
options = parser.parse_args()
root = options.root
clean = '2b448c3379502921e1156e2d6cbb2afb8882b6c6db51e06b9e11d18ed65da3c3'
fields = ('phase', 'round', 'id', 'ms', 'cpuMs', 'rssKiB', 'checksum')
sha = lambda b: hashlib.sha256(b).hexdigest()


def audit_trials(result, table):
    columns = fields + (('preflightMs', 'wallMs') if 'wallVerdict' in result else ())
    if options.export:
        with table.open('w', newline='') as f:
            writer = csv.DictWriter(f, columns, extrasaction='ignore', lineterminator='\n')
            writer.writeheader()
            writer.writerows(result['runs'])
    with table.open(newline='') as f:
        trials = list(csv.DictReader(f))
    assert len(trials) == len(result['runs']) <= result['maxRuns']
    for row, source in zip(trials, result['runs']):
        assert all(row[k] == str(source[k]) for k in columns), 'Trial differs from recorded JSON'
        assert row['checksum'] == clean and float(row['ms']) > 0

    state = result['seed']
    order = []

    def rank(phase):
        nonlocal state
        ids = [r['id'] for r in trials if r['phase'] == 'warmup-' + phase]
        assert len(set(ids)) == len(ids)
        if phase == 'G1':
            assert ids == list('ABCD')
        else:
            assert ids[0] == 'A' and 'M1' in ids
            assert ids == [m['id'] for m in result['g2']]
        order.extend(('warmup-' + phase, 0, i) for i in ids)
        for n in range(1, 4):
            keys = []
            for i in ids:
                state = (state * 1664525 + 1013904223) % (2 ** 32)
                keys.append((state, i))
            order.extend((phase, n, i) for _, i in sorted(keys))
        summary = []
        for name in ids:
            rows = [r for r in trials if r['id'] == name and r['phase'] == phase]
            assert sorted(r['round'] for r in rows) == ['1', '2', '3']
            ms = median(float(r['ms']) for r in rows)
            rss = max(int(r['rssKiB']) for r in rows)
            cpu = median(float(r['cpuMs']) for r in rows)
            saved = next(x for x in result[phase.lower()] if x['id'] == name)
            assert (ms, rss, cpu) == (saved['ms'], saved['rss'], saved['cpu'])
            if phase == 'G1' or name != 'A':
                summary.append((ms, rss, cpu, name))
        limit = 1.05 * min(summary)[0]
        return min(r[1:] for r in summary if r[0] < limit)[-1]

    parent, winner = rank('G1'), rank('G2')
    assert (parent, winner) == (result['parent'], result['final'])
    gains = []
    for n in range(1, 6):
        ids = ['A', winner] if n % 2 else [winner, 'A']
        order.extend(('validation', n, i) for i in ids)
        rows = [r for r in trials if r['phase'] == 'validation' and int(r['round']) == n]
        elapsed = {r['id']: float(r['ms']) for r in rows}
        assert result['pairs'][n-1] == dict(control=elapsed['A'], candidate=elapsed[winner])
        gains.append(100 * (1 - elapsed[winner] / elapsed['A']))
    assert order == [(r['phase'], int(r['round']), r['id']) for r in trials]
    wins = sum(g > 0 for g in gains)
    gain = median(gains)
    confirmed = wins >= 4 and gain >= 5
    assert result['verdict'] == dict(gain=gain, wins=wins, confirmed=confirmed)
    if 'wallVerdict' in result:
        wall = []
        for n in range(1,6):
            pair = {r['id']:float(r['wallMs']) for r in trials if r['phase']=='validation' and int(r['round'])==n}
            wall.append(100 * (1 - pair[winner]/pair['A']))
        wall_wins = sum(g>0 for g in wall)
        assert result['wallVerdict'] == dict(gain=median(wall), wins=wall_wins, confirmed=median(wall)>=5 and wall_wins>=4)
        print(f'Full trial | {wall_wins}/5 wins | median {median(wall):.3f}%')
    print(f'{table.name} | {len(trials)} trials | parent {parent} | candidate {winner} | {wins}/5 wins | median {gain:.3f}% | confirmed {confirmed}')


def audit_edit(result, events, totals):
    a = result['answers']
    idx, delta = a['index'], a['delta']
    assert delta and 500000 <= idx < 1000000 and len(a['steps']) <= 19
    lo, hi = 500000, 999999
    for step in a['steps']:
        m = (lo + hi) // 2
        assert m == step['m'] and (idx <= m) == step['different']
        if idx <= m:
            hi = m
        else:
            lo = m + 1
        assert (lo, hi) == (step['lo'], step['hi'])
    assert lo == hi == idx
    names = [e['what'] for e in events]
    assert names.index('Answer locked') < names.index('Choice revealed and checked')
    assert a['steps'] == [e['step'] for e in events if e['what'] == 'Probe']
    group = (37 * idx + 17) % 1000
    amount = 1 + (7919 * idx + 23) % 100000
    assert (group, amount, amount + delta) == (result['group'], result['before'], result['after'])
    assert 1 <= amount + delta <= 100000
    output = ''.join(f'{g},1000,{s + (delta if g == group else 0)}\n' for g, s in enumerate(totals))
    assert [b['checksum'] for b in result['branches']] == [clean, clean, sha(output.encode()), clean]
    print(f"edit {idx} | {delta:+} cents | {len(a['steps'])} probes | 4 hashes matched")


def verify_files():
    for path in [root / 'SHA256SUMS', root / 'qa/SHA256SUMS']:
        if path.exists():
            for entry in path.read_text().splitlines():
                digest, name = entry.split('  ', 1)
                assert Path(name).name == name
                assert sha((path.parent / name).read_bytes()) == digest, f'File changed: {name}'


if not options.export:
    verify_files()
totals = [0] * 1000
for i in range(1000000):
    totals[(37*i + 17) % 1000] += 1 + (7919*i + 23) % 100000
assert sha(''.join(f'{g},1000,{s}\n' for g, s in enumerate(totals)).encode()) == clean
proofs = sorted(root.rglob('virtax-*.json'))
assert proofs, 'Missing evidence'
for path in proofs:
    record = json.loads(path.read_text())['record']
    result, events = record['result'], record['events']
    assert record['platform'] == 'virtax' and result['platform'] == 'virtax'
    assert events[-2]['what'] == 'Inventory empty'
    machines = [e for e in events if e['what'] in ('Cold start ready', 'Fork ready')]
    for key in ('machine', 'disk', 'network'):
        assert len(set(e[key] for e in machines)) == len(machines)
    if result['kind'] == 'benchmark':
        assert len(machines) == len(result['runs']) + 1
        assert len(set(e['from'] for e in machines[1:])) == 1
        audit_trials(result, path.with_name('runs' + path.stem.removeprefix('virtax-benchmark') + '.csv'))
    else:
        assert len(machines) == 6
        audit_edit(result, events, totals)
bill = root / 'qa/usage.json'
if bill.exists():
    b = json.loads(bill.read_text())
    total = sum(b[k + '_hours'] * b['rates'][k + '_hour_micro'] for k in ['vcpu','ram_gib','disk_gib'])
    # Each metering line is rounded to an integer micro-unit.
    assert abs(total - b['cost_micro']) <= 3
    print(f"Metered {total/1e6:.6f} {b['currency'].upper()} | API {b['cost_micro']/1e6:.6f} | complete {b['complete']}")
