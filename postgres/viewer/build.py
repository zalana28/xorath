import json,sys
from pathlib import Path
root=Path(__file__).resolve().parent
data=Path(sys.argv[1]);target=Path(sys.argv[2])
def read(p):return json.loads(p.read_bytes())
records=[]
for name in ['qa1','qa2','qa3','qa4','qa5','qscale']:
 p=data/name
 if not (p/'retained.json').exists():continue
 row={key:read(p/(key+'.json')) for key in ['plan','point','source','decision','target-end','binary-end','sql-end','cold-boot','oracle']}
 row['guard']=read(p/'guard.json') if (p/'guard.json').exists() else None
 row['branches']=[read(p/f'vm{i}.json')|{'before':read(p/f'vm{i}-before.json')['before']} for i in range(8)]
 records.append(row)
pairs=[dict(plan=read(p/'plan.json'),trials=read(p/'trials.json')) for p in [data/'qb1',data/'qb2'] if (p/'closed.json').exists() and not (p/'failure.json').exists()]
doc=(root/'template.html').read_text()
cases=[]
for key in ('qp1','qp2','qp3','qp4'):
 p=data/key
 if not (p/'decision.json').is_file(): continue
 case={k:read(p/(k+'.json')) for k in ('plan','source','point','decision')}
 case['arms']=[read(p/f'arm{i}.json')|dict(match=read(p/f'arm{i}-before.json')['before']==case['source']['cut']) for i in range(8)]
 cases.append(case)
for name,tag in [('pricing.html','<!--pricing.html-->'),('pricing.js','/*pricing.js*/'),('pricing.css','/*pricing.css*/')]:
 doc=doc.replace(tag,(root/name).read_text())
if not cases:doc=doc.replace('<a href="#prices">Price test</a>','')
doc=doc.replace('/*FONT*/',(root/'font.css').read_text()).replace('<!--OFL-->',(root/'OFL.txt').read_text()).replace('/*RECORDS*/',json.dumps([records,pairs,cases],separators=(',',':')).replace('<',r'\u003c'))
target.write_text(doc)
