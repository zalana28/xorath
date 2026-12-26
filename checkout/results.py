"""Build the review sheet exclusively from the independently checked cases."""
import sys
from audit import DATA, ROOT, read, check, check_case

def generate(rows):
    lines = [
        '# Last unit · verified decisions',
        '',
        'Each cell shows the price returned to the original buyer, in cents. A, B and C name the feeds and coupon that were **kept**. The selector sees the eight results in shuffled order. The column names below come from the deal revealed after execution.',
        '',
        '| Case | None | A | B | AB | C | AC | BC | ABC | Keep | HTTP | Controller kills |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: |',
    ]
    for row in rows:
        name=row['run']
        path=f'evidence/{name}'
        prices=[str(row['prices'][i]) for i in range(8)]
        selection=['—','A','B','AB','C','AC','BC','ABC'][row['pick'] or 0]
        external=read(DATA/name/'external.json')
        codes=' / '.join(str(external[key]['status']) for key in ('first','retry'))
        values=[f'[{name}]({path}/choice.json)']+['**7606**' if x=='7606' else x for x in prices]
        values += [selection,f"[{row['reason']} · {codes}]({path}/external.json)",f"[{row['kills']}]({path}/events.jsonl)"]
        lines.append('| '+' | '.join(values)+' |')
    lines += [
        '',
        'The first eight rows use a controlled 28-second worker. The last three use an in-flight full-text query on a second host and a separate deal. Each row has its own Point. A matching price only counts if the other checks pass. A changed amount and a competing buyer both received HTTP 409 in every row.',
        '',
        '## Case 2 · the controller loses the reply',
        '',
        'The customer request started before capture. Times are milliseconds after the external client started its first request. The journal advances on takeovers too. A dash means the log entry carried no revision.',
        '',
        '| ms | Event | Phase | Revision |',
        '| ---: | --- | --- | ---: |',
    ]
    import json
    p=DATA/'qprod2'
    client=read(p/'external.json')
    for event in map(json.loads,(p/'events.jsonl').read_text().splitlines()):
        if event['kind']=='fenced':
            continue
        label='SIGKILL' if event['kind']=='killed' else event['kind']
        lines.append(f"| {event['at']-client['start']} | {label} | {event.get('phase','—')} | {event.get('rev','—')} |")
    lines += [
        '',
        'The [full event log](evidence/qprod2/events.jsonl) includes all seven rejected commands from the previous owner. Compare the [recovered arm](evidence/qprod2/retry.txt) with the [replacement checkout](evidence/qprod2/replacement.txt), then compare the [recorded writer](evidence/qprod2/final.json) with the [HTTP response](evidence/qprod2/external.json).',
        '',
        'Rebuild with `python3 -B checkout/results.py --write`. The offline judge runs the same reconstruction and rejects any difference.',
        ''
    ]
    return '\n'.join(lines)

if __name__=='__main__':
    rows=check()
    rows.extend(check_case(DATA/f'qcpu{i}', DATA/'cpu-deck.json',True) for i in range(1,4))
    smoke=DATA/'smoke'
    probe=check_case(smoke/'qprod1',smoke/'deck.json')
    assert probe['reason']=='ambiguous' and probe['kills']==3
    assert probe['point'] not in {r['point'] for r in rows}
    print('PASS separate cold-lab reproduction with two candidates and no sale')
    path=ROOT/'RESULTS.md'
    output=generate(rows)
    if sys.argv[1:]==['--write']:
        path.write_text(output)
    assert output==path.read_text()
    print('PASS review sheet matches all 11 checkouts')
