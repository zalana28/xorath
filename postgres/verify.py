"""Independent, read-only audit. Python 3.10+ standard library."""
import hashlib,json,sys,re
from pathlib import Path
if not __debug__: raise RuntimeError('Run without -O. Assertions are required.')
ROOT=Path(__file__).resolve().parent
def read(path): return json.loads(path.read_bytes())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def apps(graph):
    a={s['app']:s for s in graph['sessions']}
    assert len(a)==len(graph['sessions'])
    return a
def lock_check(state,seed):
    a=apps(state['graph'])
    assert sorted(a)==['checkout','price_ddl','promo_ddl','reindexer','shopper']
    first,second=('price_ddl','promo_ddl') if seed%2 else ('promo_ddl','price_ddl')
    d={'reindexer':[],first:['reindexer'],second:['reindexer',first],'checkout':[first,second],'shopper':[first,second]}
    assert len({s['pid'] for s in a.values()})==5
    for name,blocks in d.items():
        s=a[name]
        assert s['blockers']==sorted(a[k]['pid'] for k in blocks)
        assert s['mode']==('AccessExclusiveLock' if name.endswith('_ddl') else 'AccessShareLock')
        assert all(s[k] for k in ['started','txn','issued'])
        if blocks:
            assert s['type']=='Lock' and s['event']=='relation' and not s['granted'] and s['since']
        else:
            assert s['state']=='idle in transaction' and s['granted']
            assert s['xid']==state['prepared']['published_by']
    assert state['hidden']['count']==0 and state['prepared']['writers']==1
    assert a[first]['since']<a[second]['since']<a['shopper']['since']<a['checkout']['since']
    sockets=re.findall(r'(\w+) (\d+) socket:\[(\d+)\]',state['sockets'])
    assert {x for x,_,_ in sockets}==set(d) and len(set(x[2] for x in sockets))==5
def transcript(s):
    lines=s.splitlines()
    assert lines[0]=='ACTIONS'
    i=lines.index('STATE')
    v={'acted':list(map(json.loads,lines[1:i])),'replies':{}}
    for k in ['interim','visible','end','features','schema']:
        i+=1
        v[k]=json.loads(lines[i])
    for line in lines[i+1:]:
        if line in ['price_ddl','promo_ddl','feed_a','feed_b','shopper','checkout','reindexer']:
            name=line
            v['replies'][name]=''
        elif line:
            v['replies'][name]=json.loads(line) if line.startswith('{') else v['replies'][name]+line
    return v
def judge(b,v,ref,sku,cents):
    a=apps(b['graph'])
    w=apps(v['interim'])
    replies=v['replies']
    return (replies['shopper']==dict(pid=a['shopper']['pid'],sku=sku,cents=cents)
            and replies['checkout']==dict(pid=a['checkout']['pid'],sku=sku,cents=cents,ref=ref)
            and w=={'reindexer':a['reindexer']} and v['visible']==b['hidden']
            and v['features']==b['prepared'] and not apps(v['end'])
            and v['schema']==dict(orders=1,cents=cents,columns=['id','price','listing']))
def audit(p):
    get=lambda name:read(p/(name+'.json'))
    plan=get('plan')
    seed,n,kind=plan['seed'],plan['n'],plan['kind']
    assert plan['run']==p.name
    sku=1+(seed*151)%n
    cents=950+(sku*17+seed*37)%7700
    ref='order-'+str(seed)
    assert (ref,sku,cents)==(plan['ref'],plan['sku'],plan['cents'])
    assert plan['sha256']=={f:sha(ROOT/'src'/f) for f in ('lab.mjs','xq.sh','run.mjs')}
    assert plan['image'].startswith('docker.io/library/postgres@sha256:')
    s=get('source');src=s['source'];pt=get('point')
    assert pt['ready'] and pt['of']==s['origin']['vm'] and not pt.get('failed') and not pt.get('doubtful')
    assert pt['status']==('stopped' if kind=='all' else 'retained')
    assert pt['captureMs']>0 and pt['stopMs']>=0
    lock_check(src,seed)
    assert src['imported']==0 and src['exported'] and src['prepared']['count']==n
    assert src['prepared']['sum']>0 and src['graph']['engine'].startswith('PostgreSQL 17.')
    assert "statement timeout" in get('dump')['dump'] and "LOCK TABLE" in get('dump')['dump']
    actions=['wait','cancel-worker','cancel-price','cancel-promo','commit-now','rollback-worker','cancel-waiters','cancel-migrations']
    assert plan['actions']==actions[seed%8:]+actions[:seed%8]
    identities={k:{s['origin'][k]} for k in ('vm','disk','network')}
    def register(m,mode):
        assert m['mode']==mode and m['point']==pt['id']
        for k,ids in identities.items():
            assert m[k] and m[k] not in ids
            ids.add(m[k])
    def evaluate(label,original=True):
        v=get(label);cut=get(label+'-before');b=cut['before']
        assert v['m']==cut['m'] and v['readyMs']==cut['elapsedMs'] and 0<=v['readyMs']<=v['wallMs']
        assert v['matched'] is original and (src==b)==original
        lock_check(b,seed)
        obs=transcript((p/(label+'.txt')).read_text())
        assert obs==v['outcome']
        for a in obs['acted']:
            assert a['sent'] and a['pid']==apps(b['graph'])[a['victim']]['pid']
        valid=judge(b,obs,ref,sku,cents)
        assert v['eligible']==valid
        return v
    wins=[]
    for i,op in enumerate(plan['actions']):
        v=evaluate('vm'+str(i)); register(v['m'],'resume')
        assert op==v['op']
        r=v['outcome']
        if op in ('wait','cancel-worker'):assert len(apps(r['end']))==5
        if op in ('cancel-price','cancel-promo'):assert len(apps(r['end']))==4
        if op in ('commit-now','rollback-worker'):
            assert r['schema']['orders']==1 and len(r['schema']['columns'])==5
            assert r['features']['count']==(n if op=='commit-now' else 0)
        if op=='cancel-waiters':
            assert r['schema']['orders']==0 and all('canceling statement' in r['replies'][k] for k in ('shopper','checkout'))
        if v['eligible']:wins.append(v)
    assert len(wins)==1
    chosen=wins[0];dec=get('decision')
    assert chosen['m']['vm']==dec['winner'] and dec['action']==chosen['op']=='cancel-migrations'
    assert dec['totalMs']>=dec['decisionMs']>=max(get('vm'+str(i))['wallMs'] for i in range(8))
    expected=[dict(orders=1,cents=cents,ref=ref,sku=sku),src['prepared'],dict(count=1,sample=cents)]
    assert dec['receipt']==expected and get('retained')==dict(winner=dec['winner'],receipt=expected)
    assert get('oracle')==dict(rows=n,bad=0)
    target=evaluate('target');register(target['m'],'resume')
    te=get('target-end')
    assert target['eligible'] and te['receipt']==expected
    assert abs(te['includingCaptureAndStopMs']-te['restoreMs']-pt['captureMs']-pt['stopMs'])<=1
    for mode in ['cold','sql','binary']:
        disk=get(mode+'-boot'); register(disk['m'],mode)
        assert disk['graph']['dbid']==src['graph']['dbid']
        assert disk['graph']['start']!=src['graph']['start'] and not disk['graph']['sessions']
        assert disk['features']['count']==disk['orders']==0
        assert 'does not exist' in disk['wal'][0] and src['exported'] in disk['wal'][0]
        assert any('automatic recovery' in l for l in disk['wal'])
        if mode=='cold':continue
        comp=evaluate(mode,False);state=get(mode+'-before')['before']
        assert disk['m']==comp['m'] and comp['eligible']
        assert state['boot']!=src['boot'] and state['graph']['start']==disk['graph']['start']
        assert state['checkpoint']==src['checkpoint'] and state['bytes']==src['bytes']
        end=get(mode+'-end'); receipt=end['receipt']
        assert end['totalMs']>=comp['wallMs']
        assert receipt[0]==expected[0] and receipt[2]==expected[2]
        assert receipt[1]==dict(src['prepared'],published_by=apps(state['graph'])['reindexer']['xid'])
    if kind!='all':
        g=get('guard')
        assert (g['now']==src['graph'])==g['matches']==g['applied']==(kind=='live')
        if g['applied']:
            a=evaluate('applied')
            assert a['m']==s['origin'] and a['eligible'] and a['op']==chosen['op'] and g['probe']==expected
        else:
            assert 'price_ddl' not in apps(g['now']) and len(apps(g['now']))==4
            assert get('change')['end']==g['now'] and not (p/'applied.json').exists()
    assert get('closed')==dict.fromkeys(('machine','point','disk','network','port'),0)
    return [p.name,n,dec['totalMs'],te['includingCaptureAndStopMs'],get('sql-end')['totalMs'],get('binary-end')['totalMs']]

def pair(p):
    get=lambda name:read(p/(name+'.json'))
    plan=get('plan');s=get('source');src=s['source'];pt=get('point')
    seed,n=plan['seed'],plan['n']
    assert plan['run']==p.name and (p.name,n,seed) in [('qb1',20000,51),('qb2',300000,52)]
    assert plan['sha256']=={f:sha(ROOT/'src'/f) for f in ('lab.mjs','xq.sh','paired.mjs')}
    assert pt['of']==s['origin']['vm'] and pt['status']=='stopped' and pt['ready']
    assert pt['captureMs']>0 and pt['stopMs']>=0
    lock_check(src,seed)
    assert src['prepared']['count']==n and src['imported']==0
    a=['wait','cancel-worker','cancel-price','cancel-promo','commit-now','rollback-worker','cancel-waiters','cancel-migrations']
    assert plan['actions']==a[seed%8:]+a[:seed%8]
    expected=['binary','resume','sql'] if seed%2 else ['sql','resume','binary']
    assert expected==get('methods')==[t['method'] for t in get('trials')]
    ids={k:{s['origin'][k]} for k in ('vm','network','disk')}
    sku=1+(seed*151)%n
    cents=950+((sku*17+seed*37)%7700)
    ref='order-'+str(seed)
    for trial in get('trials'):
        mode=trial['method'];wins=[]
        assert trial['totalMs']==trial['elapsedMs']+(pt['captureMs']+pt['stopMs'] if mode=='resume' else 0)
        for i,action in enumerate(plan['actions']):
            label=mode+str(i);v=get(label);cut=get(label+'-before');b=cut['before']
            m=v['m']
            assert m==cut['m'] and m['mode']==mode and m['point']==pt['id']
            for k,items in ids.items():
                assert m[k] not in items
                items.add(m[k])
            lock_check(b,seed)
            assert (b==src)==v['matched']==(mode=='resume')
            assert 0<cut['elapsedMs']==v['readyMs']<=v['wallMs']<=trial['elapsedMs']
            if mode!='resume':
                boot=get(label+'-boot')
                assert boot['m']==m and not apps(boot['graph']) and not boot['orders'] and not boot['features']['count']
                assert src['boot']!=b['boot'] and b['graph']['start']==boot['graph']['start']!=src['graph']['start']
                assert src['checkpoint']==b['checkpoint'] and src['graph']['dbid']==b['graph']['dbid']
            assert b['prepared']==dict(src['prepared'],published_by=apps(b['graph'])['reindexer']['xid'])
            obs=transcript((p/(label+'.txt')).read_text())
            assert obs==v['outcome'] and v['op']==action
            valid=judge(b,obs,ref,sku,cents)
            assert valid==v['eligible']
            if valid:wins.append((m['vm'],action,b['prepared']))
        assert wins==[(trial['winner'],trial['op'],trial['receipt'][1])]
        assert trial['op']=='cancel-migrations'
        assert trial['receipt'][0]==dict(orders=1,cents=cents,ref=ref,sku=sku)
        assert trial['receipt'][2]==dict(count=1,sample=cents)
    assert get('closed')==dict.fromkeys(('machine','point','disk','network','port'),0)
    return p.name,{t['method']:t['totalMs'] for t in get('trials')}

def native(d):
    for variant in ('control','ipc'):
        r=read(d/(variant+'.json'));b=r['before']
        lock_check(b,41)
        assert r['after']['graph']==b['graph'] and r['after']['prepared']==b['prepared']
        if variant=='control':
            assert r['dump']['code']!=0 and 'IPC ns' in r['dump']['diagnostic'] and 'restore' not in r
        else:
            assert r['separateIPC'] and r['dump']['code']==r['restore']['code']==0
        assert r['childCancel']==dict(victim='price_ddl',pid=apps(b['graph'])['price_ddl']['pid'],sent=True)
        assert set(apps(r['parentObserved']))==set(apps(b['graph']))-{'price_ddl'}
    return 'native PostgreSQL / CRIU / fork verified'

def prices(d):
    # Independent oracle uses test inputs only after comparing saved decisions to raw client receipts.
    cases=[(-25,-1),(-1,-25),(-20,-5),(-24,-2)]
    canonical=None
    decisions=[]
    for k,deltas in enumerate(cases,1):
        name='qp'+str(k)
        p=d/name
        get=lambda f:read(p/(f+'.json'))
        plan=get('plan')
        assert plan['sha256']=={f:sha(ROOT/'src'/'price'/f) for f in ('../lab.mjs','xq.sh','rule.mjs','price.mjs')}
        assert plan['run']==name and plan['fixture']==list(deltas)
        assert plan['n']==20000 and plan['seed']==41 and plan['baseCents']==7631
        contract={'sku':6192,'ref':'order-41','cents':7606}
        assert plan['contract']==contract
        original=get('source');cut=original['cut'];point=get('point')
        assert point['ready'] and point['of']==original['source']['vm']
        assert cut['stagedVisible']==0 and cut['imported']==0 and cut['hidden']['count']==0
        assert cut['prepared']['count']==20000 and cut['prepared']['writers']==1
        a=apps(cut['graph'])
        assert sorted(a)==['checkout','feed_a','feed_b','reindexer','shopper']
        edges={'reindexer':[],'feed_a':['reindexer'],'feed_b':['reindexer','feed_a'],'shopper':['feed_a','feed_b'],'checkout':['feed_a','feed_b']}
        assert cut['prepared']['published_by']==a['reindexer']['xid']
        for app,blockers in edges.items():
            assert a[app]['blockers']==sorted(a[role]['pid'] for role in blockers)
            if app.startswith('feed'):
                assert a[app]['sql'].strip()=='LOCK TABLE catalog IN ACCESS EXCLUSIVE MODE;'
                assert a[app]['mode']=='AccessExclusiveLock' and not a[app]['granted'] and a[app]['xid']
        view={app:[s['sql'],s['state'],s['mode'],s['granted']] for app,s in a.items()}
        if canonical is None:canonical=view
        assert canonical==view
        assert len(re.findall(r'socket:\[\d+\]',cut['sockets']))==5
        ids={key:{original['source'][key]} for key in ['vm','network','disk']}
        actions=[c+'-'+tx for c in ('neither','a','b','both') for tx in ('commit','rollback')]
        assert plan['actions']==actions[k:]+actions[:k]
        results=[]
        for i,act in enumerate(plan['actions']):
            label='arm'+str(i);rec=get(label);m=rec['m']
            assert rec['op']==act and get(label+'-before')==dict(m=m,before=cut)
            assert m['point']==point['id'] and m['mode']=='resume'
            for key,seen in ids.items():
                assert m[key] not in seen
                seen.add(m[key])
            obs=transcript((p/(label+'.txt')).read_text())
            assert rec['observed']==obs and not apps(obs['end'])
            cancel,tx=act.split('-')
            removed={'neither':[],'a':['feed_a'],'b':['feed_b'],'both':['feed_a','feed_b']}[cancel]
            assert obs['acted']==[dict(victim=role,pid=a[role]['pid'],sent=True) for role in removed]
            mid=apps(obs['interim'])
            assert mid['reindexer']==a['reindexer']
            if cancel=='both':
                # Removing both exclusive waiters immediately frees both customer queries,
                # even while the worker still holds its compatible share lock. They
                # can already have completed by this sample. Verify both final PIDs below.
                assert set(mid)<= {'reindexer','shopper','checkout'}
                assert all(not z['blockers'] and z['type']!='Lock' for z in mid.values())
            else:
                assert set(mid)==set(a)-set(removed)
                survivors={a[f]['pid'] for f in ('feed_a','feed_b') if f not in removed}
                for client in ('shopper','checkout'):
                    assert set(mid[client]['blockers'])==survivors and not mid[client]['granted']
            for role,session in mid.items():
                assert session['started']==a[role]['started'] and session['pid']==a[role]['pid']
            applied={role:delta for role,delta in zip(['feed_a','feed_b'],deltas) if role not in removed}
            amount=plan['baseCents']+sum(applied.values())
            assert obs['schema']==dict(price=amount,adjustments=applied,cents=amount,orders=1,columns=['id','price','listing'])
            assert obs['visible']==cut['hidden']
            keep=tx=='commit'
            assert obs['features']==cut['prepared' if keep else 'hidden']
            shopper=dict(pid=a['shopper']['pid'],sku=contract['sku'],cents=amount)
            checkout=dict(shopper,pid=a['checkout']['pid'],ref=contract['ref'])
            assert obs['replies']['shopper']==shopper and obs['replies']['checkout']==checkout
            assert rec['result']==dict(shopper=shopper,checkout=checkout,features=obs['features'],price=amount,total=amount,orders=1,columns=obs['schema']['columns'],open=0)
            results.append(keep and amount==contract['cents'])
        decision=get('decision')
        assert decision['ok']==results and decision['after']==cut
        assert sum(results) in (0,1)
        winner=results.index(True) if any(results) else None
        assert decision['pick']==winner
        if winner is not None:
            assert decision['winner']==get('arm'+str(winner))['m']['vm']
            assert decision['receipt']==[dict(contract,orders=1),cut['prepared'],dict(count=1,sample=7606)]
            decisions.append(plan['actions'][winner])
        else:
            assert decision['winner'] is None and decision['receipt'] is None
            decisions.append('abstain')
        assert get('closed')==dict.fromkeys(('machine','point','disk','network','port'),0)
    assert decisions==['b-commit','a-commit','neither-commit','abstain']
    return decisions


def main(d):
    if (ROOT/'SHA256SUMS').exists():
        for row in (ROOT/'SHA256SUMS').read_text().splitlines():
            h,name=row.split('  ',1)
            path=ROOT/name
            assert path.resolve().is_relative_to(ROOT) and sha(path)==h,name
    mat=[x.split() for x in (ROOT/'src/matrix').read_text().splitlines()]
    assert len(mat)==6
    print('VM runs | products | eight branches ms | targeted ms | SQL ms | checkpoint ms')
    for name,n,seed,kind in mat:
        p=d/name
        plan=read(p/'plan.json')
        assert (int(n),int(seed),kind)==(plan['n'],plan['seed'],plan['kind'])
        print(*audit(p))
    print(native(d))
    for name in ('qb1','qb2'):print(*pair(d/name))
    print(prices(d))
    assert (d/'inventory.txt').read_text().splitlines()==['No machines.','No disks.','No networks.','No points.','No public ports.']
    print('PASS — six incident cuts, two matched comparisons, native controls and empty inventory')
if __name__=='__main__':main(Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'evidence')
