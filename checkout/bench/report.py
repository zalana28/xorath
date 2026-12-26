"""Stable review table with one row per timed eight-VM batch."""
import csv,io,statistics,sys,tempfile
from pathlib import Path
from audit import root,check,extract

def generate(data):
    table=io.StringIO()
    w=csv.writer(table,lineterminator='\n')
    w.writerow(['Lab','Run','Products','Seed','Position','Method','Wall seconds','Controller busy %','Controller peak GiB'])
    for h,name,n,seed,order,stats in data:
        for pos,method in enumerate(order,1):
            seconds,busy,peak=stats[method]
            w.writerow([h,name,n,seed,pos,method,f'{seconds:.3f}',f'{busy:.2f}',f'{peak:.3f}'])
    for n in (20000,300000):
        batch=[r[-1] for r in data if r[2]==n]
        for m in ['sql','binary']:
            ratios=[r[m][0]/r['resume'][0] for r in batch]
            print(n,m,'median of within-trial ratios',round(statistics.median(ratios),3),
                  'range',round(min(ratios),3),round(max(ratios),3))
    return table.getvalue()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder:
        extract(root.parent/'evidence/benchmark.tar.gz',Path(folder))
        table=generate(check(Path(folder)))
    path=root/'batches.csv'
    if sys.argv[1:]==['--write']:
        path.write_text(table)
    assert table==path.read_text()
    print('PASS all 60 benchmark rows and 480 SQL transcripts')
