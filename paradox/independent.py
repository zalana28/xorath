"""Recompute recorded outcomes with Python integer arithmetic, without npm or the JS evaluator."""
import hashlib
import json
import statistics
from pathlib import Path
import sys
if not __debug__:
    sys.exit("Assertions must be enabled")
root = Path(__file__).resolve().parent
evidence = root / "evidence"

def load(path):
    return json.loads((evidence / path).read_text())

def digest(data):
    return hashlib.sha256(data).hexdigest()

manifest = json.loads((root / 'manifest.json').read_text())
for path, checksum in manifest['files'].items():
    p = (root / path).resolve()
    assert root in p.parents and digest(p.read_bytes()) == checksum, path

assets = set()
def restored(vm, arm):
    for k in ('vm', 'disk', 'network'):
        assert vm[k] not in assets
        assets.add(vm[k])
    assert vm['reply']['run'] == arm['run']
    assert digest(vm['reply']['marker'].encode()) == arm['commitment']
    assert [e['moment'] for e in vm['events']] == ['before-capture','after-start-from-point']

def balances(state):
    assert state['epoch'] == 2
    assert len(set(state['owners'])) == 2
    assert state['owner'] == state['owners'][1]
    assert len(state['debits']) == 2
    balance = 100000
    for i, (key, amount) in enumerate([('P',30000), ('Q',5000)]):
        balance -= amount
        assert state['debits'][i] == dict(id=key,amount=amount,seq=i+1,epoch=i+1,
                                          writer=state['owners'][i],balance=balance)
    assert balance == state['balance'] == 65000

for n in [1,8,32,100]:
    run = f'px-b{n:02}'
    a,b = [load(f'{k}/{run}/result.json') for k in 'ab']
    assert a['b'] == b
    assert a['posted']['receipt'] == b['retry']['receipt']
    assert b['conflict']['status'] == 409
    assert a['final']['rev'] == b['debit']['rev']
    balances(a['final']['value'])
    ids = set()
    for t in a['ghosts']:
        restored(t, a['arm'])
        p,x = t['reply']['requests']
        assert p == dict(op='pay', id='P', amount=30000)
        assert x['id'].startswith('ghost-'+t['vm']+'-') and x['amount'] == 1
        ids.add(x['id'])
        for r in [t['repeat'], t['fresh']]:
            assert r['reason']=='STALE_OWNER' and r['status']==403 and r['rev']==a['final']['rev']
    assert len(ids) == n == len(a['ghosts'])
    print(f'{n} distinct restores, {2*n} refusals, one debit for P, final balance 65000')

def credit(family,s,x):
    if family == 'cap':
        return min((x * (1 + s//2)) // 10,5000+3000*(s%2))
    if family == 'tier':
        return (x*(1+s//2))//50 + 500 * (x + s%2 > 50000)
    assert family == 'refund'
    return x if x==50000 and s%2 else max(0,x-50*(1+s//2))

correct = refused = control = probes = 0
for family in ['cap','tier','refund']:
    path = 'b/study-'+family+'/'
    f = load(path+'frozen.json')
    arm = load(path+'result.json')['arm']
    assert len(f['cases']) == 10
    for i,case in enumerate(f['cases']):
        secret = case['policy']['secret']
        assert case['id'] == family + str(i)
        plan = case['plan']
        options = [s for s in range(4) if all(credit(family,s,x)==y for x,y in case['healthy'])]
        assert len(options)==2 and options==plan['fits']
        q=plan['question']
        assert q not in [x for x,y in case['healthy']]
        assert len({credit(family,s,q) for s in options}) == 2
        row=load(path+case['id']+'.json')
        if i >= 8:
            assert case['answer'] is None and row['selected'] is None
            refused+=1
        else:
            assert case['answer']==credit(family,secret,q)
            assert row['selected']==secret
            correct+=1
            control+=int(options[0]==secret)
        assert len(set(case['probes']))==128 and q not in case['probes']
        valid=[]
        assert [t['slot'] for t in row['trials']]==list(range(4))
        for t in row['trials']:
            restored(t,arm)
            r=t['reply']
            s=t['slot']
            assert r['outputs']==[credit(family,s,x) for x in case['probes']]
            probes+=len(r['outputs'])
            assert r['protectedRows']==109 and len(r['rows'])==12
            assert {line[0] for line in r['rows']}=={case['id']+'-'+str(k) for k in range(12)}
            ok=True
            for k,x,net,y,wallet in r['rows']:
                assert x==case['inputs'][int(k.split('-')[-1])]
                assert net+y==x and wallet-y==100000
                assert y==credit(family,s,x)
                ok &= y==credit(family,secret,x)
            if ok and r['outputs']==[credit(family,secret,x) for x in case['probes']]:
                valid.append(s)
        assert valid==[secret]
assert (correct,refused,probes)==(24,6,15360)
print(f'{correct} quote-assisted decisions, {control} first-fit successes on the same 24, {refused} abstentions, {probes} probe evaluations')
assert len(assets)==3*(141+120)
cuts=load('outer/cuts.json')
assert len(cuts)==30
for trial in cuts:
    state=trial['final']['value']
    assert state['balance']==70000 and len(state['debits'])==1
    assert len(trial['replies'])==3
    assert all(r['receipt']==state['debits'][0] for r in trial['replies'])
double=load('outer/double2-b.json')
assert len(double)==10
for trial in double:
    balances(trial['final']['value'])
    assert sum(t.get('won',False) for t in trial['attempts'])==1
    assert trial['premature']['won']==False
isolated=load('outer/split2-c.json')
assert len(isolated)==5
for t in isolated:
    assert t['end']-t['start']>=14900 and t['init']['rev']==t['restored']['rev']
    assert all(w['start']<=t['start']<t['end']<=w['end'] for w in t['windows'])
    assert len(t['attempts'])==10 and all(r['error'] for r in t['attempts'])
    assert t['retry']['status']==201
print('30 dropped responses, 10 coordinator exits, 5 partitions. Median recovery in ms',statistics.median(t['elapsed'] for t in double))
loss=load('outer/host.json')
balances(loss['proof']['final']['value'])
assert loss['proof']==load('b/loss-retry-b/result.json')
assert loss['proof']['retry']['receipt']==loss['proof']['original']['posted']['receipt']
assert loss['proof']['premature']==False and loss['absent'] and loss['standbyPresent']
print('Surviving member C confirms B. Ledger validation complete.')

for folder in ['judge','reinstalled','packaged']:
    a,b=[load(f'{folder}/{k}.json') for k in 'ab']
    assert a['b']==b and a['n']==len(a['ghosts'])==1
    restored(a['ghosts'][0],a['arm'])
    balances(a['final']['value'])
    assert a['ghosts'][0]['fresh']['reason']=='STALE_OWNER'
    assert a['ghosts'][0]['repeat']['reason']=='STALE_OWNER'

first=load('failed/first-ledger.json')
assert first['balance']==70000 and first['debits']==[load('failed/initial-a/original.json')['posted']['receipt']]
assert len(first['owners'])==1 and first['epoch']==1
assert 'etcd status 503' in (evidence/'failed/first-survivor.log').read_text()
r=loss['proof']
assert r['interruptions'][0]['error']=='etcd status 503'
assert r['fromLastPulseMs']==r['settled']-r['events'][-1][1]
assert int(r['first']['rev'])<int(r['promoted'])<int(r['final']['rev'])
assert r['events'][-1][1]<r['expired']<r['settled']
assert all(a[0]<b[0] and a[1]<b[1] and int(a[2])<int(b[2]) for a,b in zip(r['events'],r['events'][1:]))
print('Validated all three Judge Mode samples, first failed election and subsequent successful retry.')

def utf8(record):
    return json.dumps(record,ensure_ascii=False,separators=(',',':')).encode()

for name,n in [('two',2),('eight',8),('packaged',2)]:
    f=load('python/'+name+'.json')
    assert f['n']==len(f['branches'])==n
    stream=b''.join(utf8(row)+b'\n' for row in f['tail'])
    assert f['sourceHashes']['tail.ndjson']==digest(stream)
    for file in ['vmfork.py','example.py']:
        assert f['sourceHashes'][file]==digest((root/'vmfork'/file).read_bytes())
    offset=f['parked']['checkpoint']['offset']
    assert stream[offset-1:offset+1]=='é'.encode() and f['parked']['checkpoint']['transaction']
    assert f['sourceHashes']['job.json']==digest(utf8(dict(prefix=f['prefix'],plans=f['plans'],offset=offset)))
    assert len(f['prefix'])==64 and len(f['tail'])==5
    good=[]
    nonces=set()
    inherited=set()
    for ix,branch in enumerate(f['branches']):
        info=branch['reply']
        assert info['index']==ix and info['machine']==branch['vm']
        for k in ['vm','disk','network']:
            assert branch[k] not in assets
            assets.add(branch[k])
        assert info['pid']==f['parked']['pid']==info['resumed_pid']
        assert info['checkpoint']==f['parked']['checkpoint']
        assert digest(info['marker'].encode())==f['parked']['commitment']
        assert [e['moment'] for e in branch['events']]==['before-capture','after-start-from-point']
        assert not branch['reassigned']
        nonces.add(info['nonce'])
        inherited.add(info['inherited'])
        assert info['receipt']==digest(utf8(info['result']))
        tenant_key,check_amount,dedupe=f['plans'][ix]
        rows=list(f['prefix'])
        statuses=[]
        for tenant,ref,value in f['tail']:
            prev=next((amt for owner,key,amt in rows if key==ref and (owner==tenant or not tenant_key)),None)
            if prev is None or not dedupe:
                rows.append([tenant,ref,value])
                statuses.append(201)
            else:
                statuses.append(409 if check_amount and prev!=value else 200)
        assert info['result']==dict(outcomes=statuses,rows=rows,cursor=len(stream),transaction=False)
        if statuses==[200,409,201,201,200] and len(rows)==66:
            good.append(branch['vm'])
            assert f['after']['result']==info['result'] and f['after']['receipt']==info['receipt']
    assert len(nonces)==n and len(inherited)==1
    assert good==f['surviving']==[f['after']['machine']]==[f['owner']['value']['vm']]
    assert f['portBefore']['port']==f['portAfter']['port']==31415
    assert f['portBefore']['id']==f['portAfter']['id']
    assert f['portBefore']['machine']==f['source']!=f['portAfter']['machine']==good[0]
    assert f['secondClaim'] is None and f['closed']
    assert f['before']['status']==f['after']['status']==200
    print(f'{n} Python continuations, one owner and the same Virtax port, {len(nonces)} reseeded streams.')
