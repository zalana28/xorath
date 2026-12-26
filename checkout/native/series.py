from check import check,here,read,fields
from statistics import median
def audit():
    folder=here.parent/'evidence/native'
    check(read(folder/'fanout.json'))
    runs=[read(folder/f'{h}-{i}.json') for h in ('b1','b4') for i in range(1,6)]
    assert len({fields(r['source'])['graph']['dbid'] for r in runs})==10
    for r in runs:
        check(r)
    times=[r['elapsedMs']/1000 for r in runs]
    print('CRIU 10 fresh clusters / 80 actions, min, median, max in seconds',min(times),median(times),max(times))
if __name__=='__main__':
    audit()
