"""Independent reconstruction from the deal, SQL replies, guest handles and etcd log."""
import collections
import hashlib
import json
import re
from pathlib import Path
from workload import workload

if not __debug__:
    raise RuntimeError('Assertions required')
ROOT=Path(__file__).resolve().parent
DATA=ROOT/'evidence'
EMPTY=dict.fromkeys(('machine','network','disk','point','port'),0)
QUOTE=dict(ref='buyer',sku=41,cents=7606)

def read(path):
    return json.loads(path.read_bytes())

def digest(payload):
    return hashlib.sha256(payload).hexdigest()

def check_graph(cut,cpu):
    db=cut['db']
    assert db['engine'].startswith('PostgreSQL 17.12') and db['id'] and db['start']
    sequence=['worker','feed_a','feed_b','coupon','buyer','rival']
    clients={a['name']:a for a in db['sessions']}
    assert set(clients)==set(sequence) and len(db['sessions'])==6
    assert len({a['xid'] for a in clients.values() if a['xid']})==6
    pids=[]
    for i,name in enumerate(sequence):
        a=clients[name]
        assert a['state']=='active' and a['started'] and a['txn'] and a['pid'] not in pids
        assert a['blocks']==sorted(pids) and a['granted']==(i==0)
        if i:
            assert a['request']=='LOCK TABLE inventory IN ACCESS EXCLUSIVE MODE;'
            assert a['since'] and a['mode']=='AccessExclusiveLock' and a['event']=='relation'
        else:
            assert a['mode']=='AccessShareLock' and a['xid']
            if cpu:
                query=(ROOT/'src/workload.sql').read_text().strip()
                assert query[query.index('INSERT INTO ranking'):]==a['request'] and 'pg_sleep' not in a['request']
            else:
                assert a['event']=='PgSleep'
        pids.append(a['pid'])
    socks=[re.fullmatch(r'(\w+) (\d+) socket:\[(\d+)\]',x.strip()) for x in cut['sockets']]
    assert [m[1] for m in socks]==sequence
    assert len({m[2] for m in socks})==len({m[3] for m in socks})==6
    return clients

def oracle(offers,mask):
    return max(7601,7631-sum(v for i,v in enumerate(offers) if mask & (1<<i)))

def check_case(p,deck,cpu=False):
    get=lambda name:read(p/(name+'.json'))
    plan=get('plan')
    mode=plan['mode']
    assert plan['run']==p.name and plan['quote']==QUOTE
    assert mode in ('normal','loss','drift','drill') and not (p/'failure.json').exists()
    idx=int(plan['index'])
    assert p.name==('qcpu' if cpu else 'qprod')+str(idx+1)
    assert digest(deck.read_bytes())==plan['commitment']
    expected=read(deck)[idx]
    order,offers=expected['order'],expected['offers']
    assert order==plan['order'] and sorted(order)==list(range(8))
    assert len(offers)==3 and all(type(x) is int and 0<x<30 for x in offers)
    hashes={f.name:digest(f.read_bytes()) for f in (ROOT/'src').glob('*.mjs')}
    hashes['xq.sh']=digest(workload().encode() if cpu else (ROOT/'src/xq.sh').read_bytes())
    for f,rel in [('lab.mjs','postgres/src/lab.mjs'),('journal.mjs','resurrection/journal.mjs')]:
        hashes[f]=digest((ROOT.parent/rel).read_bytes())
    assert hashes==plan['hashes'] and get('closed')==EMPTY
    src=get('source')
    cut,point=src['cut'],src['point']
    assert src['source']['mode']=='origin' and src['source']['point'] is None
    assert point['boot'] and point['id']
    assert point['of']==src['source']['vm'] and point['status']=='stopped'
    sessions=check_graph(cut,cpu)
    end=get('final')
    s=end['state']
    assert s['intent']==QUOTE and s['phase']=='done' and s['point']==point and s['cut']==cut
    events=list(map(json.loads,(p/'events.jsonl').read_text().splitlines()))
    kinds=[e['kind'] for e in events]
    assert [e['at'] for e in events]==sorted(e['at'] for e in events)
    def selected(k):
        return [e for e in events if e['kind']==k]
    def only(k):
        occurrences=selected(k)
        assert len(occurrences)==1,f'{p.name}: expected one {k} event, got {len(occurrences)}'
        return occurrences[0]
    ids={key:{src['source'][key]} for key in ('vm','network','disk')}
    def branch(label,mask,stopped=False):
        item=read(p/(label+'.before'))
        m=item['m']
        assert item['before']==cut and item['mask']==mask
        assert m['point']==point['id'] and m['mode']=='resume'
        for key in ids:
            assert m[key] not in ids[key]
            ids[key].add(m[key])
        if stopped:
            assert not (p/(label+'.txt')).exists()
            return m['vm'],None
        price=oracle(offers,mask)
        buyer,rival,ledger=map(json.loads,(p/(label+'.txt')).read_text().splitlines())
        assert buyer==dict(ref='buyer',status='sold',pid=sessions['buyer']['pid'],cents=price)
        assert rival==dict(ref='rival',status='sold-out',pid=sessions['rival']['pid'],cents=None)
        assert ledger==dict(orders=[dict(ref='buyer',sku=41,cents=price)],price=price,
                         units=0,coupons=int(bool(mask&4)),ranked=20000,wrong=0,
                         writers=1,writer=sessions['worker']['xid'])
        return m['vm'],dict(before=cut,buyer=buyer,rival=rival,ledger=ledger)
    decision=only('decision')
    assert len(s['results'])==len(decision['armVms'])==8
    visible={}
    for i,mask in enumerate(order):
        stopped=mode=='drill' and i==0
        vm,result=branch('vm'+str(i),mask,stopped)
        if stopped:
            ev=only('recovered-arm')
            assert ev['from']==vm and ev['mask']==mask
            vm,result=branch('retry',mask)
            assert ev['to']==vm
        assert vm==decision['armVms'][i] and result==s['results'][i]
        visible[mask]=result['buyer']['cents']
    assert s['first'] in ids['vm']-{src['source']['vm']}
    if mode=='drill':
        assert len(selected('recovered-arm'))==1
    else:
        assert s['first'] in decision['armVms']
    matches=[visible[x]==7606 for x in order]
    index=matches.index(True) if sum(matches)==1 else None
    reason='unique' if index is not None else 'ambiguous' if any(matches) else 'impossible'
    assert get('choice')==decision['choice']==dict(ok=matches,pick=index,reason=reason)
    transition=['request','owner','captured','partial','collected']
    if index is None:
        assert 'pick' not in s and 'vm' not in s and not (p/'probe.json').exists()
        transition+=['abstained']
    else:
        transition+=['chosen','checked']
        vm=decision['armVms'][index]
        assert index==s['pick']
        if mode=='drill':
            assert only('winner-lost')['vm']==vm and only('winner-lost')['status']=='stopped'
            vm,replayed=branch('replacement',order[index])
            assert replayed==s['results'][index]
            assert only('winner-replayed')['vm']==vm and only('winner-replayed')['mask']==order[index]
            assert re.fullmatch(r'ERROR:  40P01: deadlock detected\n\[1, 1\]\n\[2, 2\]',get('deadlock')['race'])
        assert vm==s['vm']
        retry,conflict,proof=get('probe')
        for row,expected_status in [(retry,'retry'),(conflict,'conflict')]:
            assert row['pid']!=sessions['buyer']['pid'] and row['ref']=='buyer'
            assert row['status']==expected_status and row['cents']==7606
        assert proof==dict(orders=1,total=7606,units=0)
        if mode=='drift':
            transition+=['price-changed','price-returned','refused']
            assert int(only('checked')['rev'])<int(only('price-changed')['rev'])<int(only('price-returned')['rev'])
            assert only('rejected-stale')['seen']==only('checked')['rev']
            assert only('rejected-stale')['actual']==only('price-returned')['rev']
            reason='drift'
        else:
            transition+=['committed']
            # A takeover of a checked state itself increments the etcd revision.
            prior=events[kinds.index('committed')-1]
            assert prior['phase']=='checked' and prior['kind']==('takeover' if mode=='drill' else 'checked')
            assert only('duplicate-blocked')['seen']==prior['rev']
            assert int(prior['rev'])<int(only('committed')['rev'])
            if mode in ('drill','loss'):
                assert only('admitted-lost')['vm']==vm and only('admitted-lost')['status']=='stopped'
                assert only('switch-refused')['vm']==vm
            reason='sold'
    for kind,expected_count in {
        'recovered-arm':mode=='drill', 'winner-lost':mode=='drill' and index is not None,
        'winner-replayed':mode=='drill' and index is not None,
        'admitted-lost':reason=='sold' and mode in ('loss','drill'),
        'switch-refused':reason=='sold' and mode in ('loss','drill'),
        'rejected-stale':reason=='drift', 'duplicate-blocked':reason=='sold'
    }.items():
        assert len(selected(kind))==int(expected_count)
    assert s['reason']==reason and s['price']==7606
    assert s['version']==(3 if reason=='drift' else 1)
    revisions=[e for e in events if 'rev' in e and e['kind']!='killed']
    assert [e['kind'] for e in revisions if e['kind']!='takeover']==transition
    revs=[int(e['rev']) for e in revisions]
    epoch=0
    for e in revisions:
        if e['kind'] in ('owner','takeover'):
            epoch+=1
        assert e['epoch']==epoch
    assert revs==sorted(set(revs)) and end['rev']==revisions[-1]['rev']
    assert [e['op'] for e in selected('fenced')]==['capture','collect','select','check','commit','finish','commit']
    assert all(e['bound']==1 for e in selected('fenced'))
    assert [e['claimed'] for e in selected('fenced')]==[1]*6+[2]
    cuts=['captured','partial']+(['chosen','checked'] if index is not None else [])+['done']
    assert [e['phase'] for e in selected('killed')]==(cuts if mode=='drill' else [])
    assert [e['epoch'] for e in selected('takeover')]==list(range(2,3+len(selected('killed'))))
    assert s['epoch']==2+len(selected('killed'))
    for i,e in enumerate(events):
        if e['kind']=='killed':
            assert e['signal']=='SIGKILL' and events[i+1]['kind']=='takeover'
            assert events[i+1]['phase']==e['phase'] and events[i+1]['epoch']==e['epoch']+1
            assert e['rev']==[x['rev'] for x in events[:i] if 'rev' in x][-1]
    external=get('external')
    assert only(transition[-1])['at']<=external['end']
    assert external['start']<=only('request')['at']<=only('captured')['at']<decision['at']<=external['end']
    if reason=='sold':
        row=dict(**QUOTE,writer=vm)
        assert s['writer']==vm and s['units']==0 and s['orders']==[row]
        assert external['first']==dict(status=201,body=row)
        assert external['retry']==dict(status=200,body=row)
    else:
        assert s['orders']==[] and 'writer' not in s and s['units']==1
        assert external['first']==external['retry']==dict(status=422,body=dict(reason=reason))
    assert external['conflict']==dict(status=409,body=dict(reason='conflict'))
    assert external['rival']==dict(status=409,body=dict(reason='reservation unavailable'))
    return dict(run=p.name,point=point['id'],prices=visible,mode=mode,reason=reason,
                pick=order[index] if index is not None else None,kills=len(selected('killed')),
                seconds=(external['end']-external['start'])/1000)

def one_arm(rows):
    # Grant an oracle the majority answer in every bucket, including hindsight.
    # For a fixed action all the other business fields besides price are constant.
    upper=[]
    for mask in range(8):
        groups=collections.defaultdict(collections.Counter)
        for row in rows:
            groups[row['prices'][mask]][row['pick']]+=1
        upper.append(sum(max(group.values()) for group in groups.values()))
    return upper

def verify_deck(path):
    # Independently check the generated design, including unplayed rows.
    cards=read(path)
    assert len(cards)==8
    for card in cards:
        assert set(card)=={'order','offers'}
        assert sorted(card['order'])==list(range(8))
    offers=[card['offers'] for card in cards]
    k=next(a for a,b,c in offers if a==b and a!=25)
    c=offers[0][-1]
    assert k in range(11,14) and c in range(6,9)
    assert sorted(offers)==sorted([[25,k,c],[k,25,c],[25-c,k,c],[k,25-c,c],
                                   [25-k,k,c],[k,25-k-c,c],[25,25,c],[k,k,c]])

def check():
    for path in (DATA/'deck.json',DATA/'cpu-deck.json',DATA/'smoke/deck.json'):
        verify_deck(path)
    deck=DATA/'deck.json'
    rows=[check_case(DATA/('qprod'+str(i)),deck) for i in range(1,9)]
    assert len(read(deck))==len(set(r['point'] for r in rows))==8
    assert sum(r['pick'] is not None for r in rows)==6
    assert {'drift','ambiguous','impossible','sold'}=={r['reason'] for r in rows}
    assert any(r['mode']=='drill' and r['reason']=='sold' for r in rows)
    assert any(r['mode']=='loss' and r['reason']=='sold' for r in rows)
    assert max(one_arm(rows))<8
    assert sum(r['kills'] for r in rows)==8
    assert collections.Counter(r['reason'] for r in rows)==dict(sold=5,ambiguous=1,impossible=1,drift=1)
    print('PASS 8 checkouts, 64 choices,',sum(r['kills'] for r in rows),'controller kills, 56 stale commands refused')
    print('One-observation hindsight ceiling by intervention mask:',one_arm(rows))
    cpu=[check_case(DATA/f'qcpu{i}',DATA/'cpu-deck.json',True) for i in (1,2,3)]
    assert {row['reason'] for row in cpu}=={'sold','ambiguous','impossible'}
    assert len({read(DATA/r['run']/'plan.json')['key'] for r in rows+cpu})==11
    assert len({read(DATA/r['run']/'source.json')['cut']['db']['id'] for r in rows+cpu})==11
    assert len({r['point'] for r in rows+cpu})==11
    print('PASS 3 independent CPU-bound cuts, 24 SQL guests', [r['reason'] for r in cpu])
    return rows
if __name__=='__main__':
    check()
