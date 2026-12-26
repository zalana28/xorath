"""Replay matched rehearsals, from the actual psql output to the timing chart."""
import hashlib
import itertools
import json
import statistics
import sys
import tarfile
import tempfile
from pathlib import Path
from build import driver, root, src
sys.path.insert(0,str(src.parent))
from verify import read, lock_check, judge, transcript, apps, sha

EMPTY = dict.fromkeys(('machine','point','disk','network','port'),0)
METHODS = ('resume','sql','binary')
ACTIONS = ['wait','cancel-worker','cancel-price','cancel-promo','commit-now',
           'rollback-worker','cancel-waiters','cancel-migrations']

def audit(p, n, seed, order):
    get = lambda name: read(p / (name+'.json'))
    plan, base, pt = map(get, ('plan','source','point'))
    assert not (p/'failure.json').exists()
    assert (plan['run'],plan['n'],plan['seed']) == (p.name,n,seed)
    hashes = {f:sha(src/f) for f in ('lab.mjs','xq.sh')}
    hashes['paired.mjs'] = hashlib.sha256(driver().encode()).hexdigest()
    hashes['resources.mjs'] = sha(root/'resources.mjs')
    assert plan['sha256'] == hashes
    cut = base['source']
    lock_check(cut,seed)
    assert cut['prepared']['count']==n and cut['imported']==0
    assert pt['of']==base['origin']['vm'] and pt['ready'] and pt['status']=='stopped'
    assert pt['captureMs']>0 and pt['stopMs']>=0
    assert plan['actions']==ACTIONS[seed%8:]+ACTIONS[:seed%8]
    trials=get('trials')
    assert sorted(order)==sorted(METHODS)
    assert order==get('methods')==[t['method'] for t in trials]
    assert get('closed')==EMPTY
    sku=1+(seed*151)%n
    ref,cents='order-'+str(seed),950+(sku*17+seed*37)%7700
    assert (plan['sku'],plan['ref'],plan['cents'])==(sku,ref,cents)
    ids={k:{base['origin'][k]} for k in ('vm','network','disk')}
    stats={}
    for t in trials:
        mode=t['method']
        cost=pt['captureMs']+pt['stopMs'] if mode=='resume' else 0
        assert t['totalMs']==t['elapsedMs']+cost
        r=t['resources']
        ticks=r['ticks']
        assert len(ticks)==8 and sum(ticks)>0 and min(ticks)>=0
        assert r['samples']>=2 and 0<r['initialKiB']<=r['peakKiB']
        busy=100*(1-(ticks[3]+ticks[4])/sum(ticks))
        stats[mode]=(t['totalMs']/1000, busy,r['peakKiB']/1048576)
        wins=[]
        for i,action in enumerate(plan['actions']):
            label=mode+str(i)
            v,b=get(label),get(label+'-before')
            m,prior=v['m'],b['before']
            assert m==b['m'] and m['mode']==mode and m['point']==pt['id']
            for k,items in ids.items():
                assert m[k] not in items
                items.add(m[k])
            lock_check(prior,seed)
            assert (prior==cut)==v['matched']==(mode=='resume')
            assert 0<b['elapsedMs']==v['readyMs']<=v['wallMs']<=t['elapsedMs']
            if mode!='resume':
                boot=get(label+'-boot')
                assert boot['m']==m and not apps(boot['graph'])
                assert boot['orders']==boot['features']['count']==0
                assert cut['boot']!=prior['boot'] and cut['graph']['start']!=prior['graph']['start']==boot['graph']['start']
                assert cut['checkpoint']==prior['checkpoint']
                assert cut['graph']['dbid']==prior['graph']['dbid']
            assert prior['prepared']==dict(cut['prepared'],published_by=apps(prior['graph'])['reindexer']['xid'])
            obs=transcript((p/(label+'.txt')).read_text())
            assert obs==v['outcome'] and action==v['op']
            assert judge(prior,obs,ref,sku,cents)==v['eligible']
            if v['eligible']:
                wins.append((m['vm'],action,prior['prepared']))
        assert wins==[(t['winner'],'cancel-migrations',t['receipt'][1])]
        assert t['op']=='cancel-migrations'
        assert t['receipt'][0]==dict(orders=1,cents=cents,ref=ref,sku=sku)
        assert t['receipt'][2]==dict(count=1,sample=cents)
    return stats,pt['id']

def rows(folder,host=None):
    for line in (root/'plan.txt').read_text().splitlines():
        machine,name,n,seed,order=line.split()
        if host and host!=machine:
            continue
        yield machine,name,int(n),int(seed),order.split(',')

def check(folder,host=None):
    data=[]
    points=set()
    for h,name,size,seed,order in rows(folder,host):
        stats,point=audit(folder/name,size,seed,order)
        assert point not in points
        points.add(point)
        data.append((h,name,size,seed,order,stats))
    assert len(data)==(4 if host else 20)
    assert len({r[3] for r in data})==len(data)
    for size in (20000,300000):
        batch=[r for r in data if r[2]==size]
        assert len(batch)==(2 if host else 10)
        if not host:
            assert set(tuple(r[4]) for r in batch)==set(itertools.permutations(METHODS))
            assert len({r[0] for r in batch})==5
        for method in METHODS:
            t,c,m=zip(*(r[5][method] for r in batch))
            print(size,method,len(t),f'{min(t):.3f} / {statistics.median(t):.3f} / {max(t):.3f} s, CPU {statistics.median(c):.1f}%, peak {statistics.median(m):.2f} GiB')
    return data

def extract(archive,folder):
    with tarfile.open(archive,'r:gz') as tf:
        for m in tf:
            assert m.isfile() and 0<m.size<2_000_000
            dst=folder/m.name
            assert dst.resolve().is_relative_to(folder.resolve()) and not dst.exists()
            dst.parent.mkdir(parents=True,exist_ok=True)
            dst.write_bytes(tf.extractfile(m).read())

if __name__=='__main__':
    if len(sys.argv)>1:
        check(Path(sys.argv[1]),sys.argv[2])
    else:
        with tempfile.TemporaryDirectory() as folder:
            extract(root.parent/'evidence/benchmark.tar.gz',Path(folder))
            check(Path(folder))
        print('PASS 20 matched trials, 60 batches, 480 migration VMs')
