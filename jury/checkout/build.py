"""Compile verified operator records to an offline, single-file judge replay."""
import base64
import csv
import json
from pathlib import Path
import statistics
import sys

here = Path(__file__).resolve().parent
root = here.parents[1]
sys.path.insert(0, str(root/'checkout'))
from audit import DATA, check, read

def records():
    runs = check()
    p = DATA/'qprod2'
    events = [json.loads(line) for line in (p/'events.jsonl').read_text().splitlines()]
    receipt = read(p/'external.json')
    stages = []
    for i, event in enumerate(events):
        if event['kind'] == 'killed':
            nxt = events[i+1]
            assert nxt['kind']=='takeover' and event['phase']==nxt['phase']
            stages.append(dict(kill=event, recovery=nxt, ms=event['at']-receipt['start']))
    assert len(stages)==5 and runs[1]['mode']=='drill'
    commit, = (e for e in events if e['kind']=='committed')
    assert commit['at'] < stages[-1]['kill']['at'] and stages[-1]['kill']['rev']==commit['rev']
    state = read(p/'final.json')['state']
    assert state['orders']==[receipt['first']['body']]==[receipt['retry']['body']]
    for run, card in zip(runs, read(DATA/'deck.json'), strict=True):
        folder = DATA/run['run']
        run.update(offers=card['offers'], order=card['order'], choice=read(folder/'choice.json'),
                   http=read(folder/'external.json'), events=[json.loads(line) for line in
                   (folder/'events.jsonl').read_text().splitlines() if line.strip()])
        run['prices'] = [run['prices'][i] for i in range(8)]
    with (root/'checkout/bench/batches.csv').open() as f:
        table = list(csv.DictReader(f))
    perf = {}
    for n in ('20000','300000'):
        selected = [v for v in table if v['Products']==n]
        summary = {}
        for m in ['resume','sql','binary']:
            by_trial = {v['Run']:float(v['Wall seconds']) for v in selected if v['Method']==m}
            assert len(by_trial)==10
            if m=='resume':
                base = by_trial
            summary[m] = dict(median=round(statistics.median(by_trial.values()),3),
                              ratio=round(statistics.median(t/base[k] for k,t in by_trial.items()),2))
        perf[n] = summary
    return dict(runs=runs, stages=stages, commit=commit, quote=state['intent']['cents'],
                sessions=len(state['cut']['db']['sessions']), final=state['orders'][0], perf=perf)

def render():
    data=records()
    template=(here/'template.html').read_text()
    inserts={'FONT': base64.b64encode((here/'latin.woff2').read_bytes()).decode(),
             'CSS':(here/'replay.css').read_text(), 'JS':(here/'replay.js').read_text(),
             'DATA':json.dumps(data,separators=(',',':')).replace('<',r'\u003c')}
    for k,v in inserts.items():
        marker='{{'+k+'}}'
        assert template.count(marker)==1
        template=template.replace(marker,v)
    return template

if __name__ == '__main__':
    output=Path(sys.argv[1])
    output.parent.mkdir(exist_ok=True,parents=True)
    output.write_text(render())
    print('Rebuilt the five-crash replay from qprod2 and all eight cases.')
