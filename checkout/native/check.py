"""Check restored SQL effects, not just a successful CRIU exit."""
import json
import sys
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parents[1]/'postgres'))
from verify import read, transcript, judge, lock_check
def fields(raw):
    row=raw.splitlines()
    return dict(graph=json.loads(row[0]),sockets=row[1],prepared=json.loads(row[2]),hidden=json.loads(row[3]))

def check(report):
    assert report['ready']==len(report['branches'])==8
    assert report['criu'].endswith('4.2') and '18.7' in report['engine']
    source=fields(report['source'])
    lock_check(source,41)
    names=['wait','cancel-worker','cancel-price','cancel-promo','commit-now','rollback-worker','cancel-waiters','cancel-migrations']
    wins=[]
    for action,item in zip(names,report['branches'],strict=True):
        assert 'error' not in item and item['op']==action
        assert 0<=item['startMs']<=item['copiedMs']<=report['releaseMs']<=item['endMs']
        assert item['endMs']+report['dumpMs']<=report['elapsedMs']
        before=fields(item['before'])
        lock_check(before,41)
        assert before['graph']==source['graph'] and before['prepared']==source['prepared']
        assert before['sockets']!=source['sockets']
        if judge(before,transcript(item['result']),'order-41',6192,7631):
            wins.append(item['op'])
            assert list(map(json.loads,item['probe'].splitlines()))==[
                dict(orders=1,cents=7631,ref='order-41',sku=6192),source['prepared'],dict(count=1,sample=7631)]
    assert wins==['cancel-migrations']
    print('PASS CRIU 8 concurrent restores, 8 matching SQL graphs, socket identifiers changed, one winner')
if __name__=='__main__':
    check(read(here.parent/'evidence/native/fanout.json'))
