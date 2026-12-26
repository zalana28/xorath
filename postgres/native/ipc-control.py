"""Native control on the isolated Ubuntu lab node. Only the child created below is targeted."""
import json,os,subprocess as sp,time,re,tempfile
from pathlib import Path
root=Path.cwd().resolve()
bin=root/'isolated/unpack/usr/lib/postgresql/18/bin'
assert bin.is_dir() and os.getuid()!=0 and (root/'xq.sh').is_file()
tmp=Path(tempfile.mkdtemp(dir=root/'isolated',prefix='ctrl-'))
wd=tmp/'store'
env=dict(PATH=f'{bin}:/usr/bin:/bin:/usr/sbin',HOME=str(tmp),LC_ALL="C",XR_HOME=str(tmp),PGHOST=str(wd))
def run(args,**kw):return sp.run(args,cwd=tmp,env=env,capture_output=True,text=True,timeout=75,**kw)
def check(args):
 o=run(args)
 if o.returncode:raise RuntimeError(o.stderr[-480:])
 return o.stdout.strip()
body=(root/'xq.sh').read_text().replace('/usr/lib/postgresql/17/bin',str(bin)).replace('/var/lib/postgresql/xq',str(wd)).replace('/tmp/failed',str(tmp/'failed')).replace('/tmp/xq.log',str(tmp/'xq.log')).replace('/tmp/boot.',str(tmp/'boot.'))
body=body.replace('pg_ctl start -w -D "$PGDATA" -l "$dir/postgres.log"',r'''postgres -D "$PGDATA" >postgres.log 2>&1 &
  echo "$!" >server.pid
  for i in {1..100};do if pg_isready -q;then break;fi;sleep 0.05;done''')
body=body.replace('exec sleep infinity','while test ! -e "$XR_HOME/finish"; do sleep 1;done')
body=body.replace("initdb -D","initdb -U postgres -D")
script=tmp/'native.sh'
script.write_text('if test "$1" = origin;then echo $$ > "$XR_HOME/leader";fi\n'+body)
report={'engine':check(['postgres','--version']),'criu':check(['criu','--version']),'check':(root/'isolated/criu.check').read_text().strip(),'kernel':os.uname().release}
def save():
 (root/'runs/ipc.json').write_text(json.dumps(report,indent=2)+'\n')
def fetch():
 lines=check(['bash',str(script),'snapshot']).splitlines()
 return dict(graph=json.loads(lines[0]),sockets=lines[1],prepared=json.loads(lines[2]),hidden=json.loads(lines[3]))
def operation(action,extra):
 start=time.monotonic()
 r=run(['sudo','-n','/usr/sbin/criu',action,'--shell-job','--file-locks','-D',str(tmp/'images'),'-o',action+'.log',*extra])
 msg=check(['sudo','-n','tail','-n','12',str(tmp/'images'/f'{action}.log')]) if (tmp/'images'/f'{action}.log').exists() else r.stderr
 report[action]=dict(code=r.returncode,ms=round(1000*(time.monotonic()-start)),diagnostic=msg.replace(str(tmp),'$WORK').replace(str(root),'$LAB')[-900:])
 save()
 return not r.returncode
with (tmp/'xq.log').open('w') as log:
 p=sp.Popen(['sudo','-n','unshare','--ipc','--','setpriv','--reuid='+str(os.getuid()),'--regid='+str(os.getgid()),'--clear-groups','env','-i',*[k+'='+v for k,v in env.items()],'setsid','--wait','bash',str(script),'origin','20000','41'],cwd=tmp,env=env,stdin=sp.DEVNULL,stdout=log,stderr=log,start_new_session=True)
 try:
  for _ in range(600):
   if p.poll()!=None:raise RuntimeError((tmp/'xq.log').read_text()[-450:])
   if (tmp/'boot.origin').exists():break
   time.sleep(.1)
  report['before']=fetch()
  assert len(report['before']['graph']['sessions'])==5
  leader=int((tmp/'leader').read_text())
  assert Path(f'/proc/{leader}').stat().st_uid==os.getuid()
  assert p.poll() is None and os.getsid(leader)==leader
  report['separateIPC']=True
  assert str(script).encode() in Path(f'/proc/{leader}/cmdline').read_bytes()
  report['root']=leader
  (tmp/'images').mkdir()
  save()
  dumped=operation('dump',['-t',str(leader)])
  if dumped:
   p.wait(timeout=10)
   if not operation('restore',['--restore-detached']):raise RuntimeError('native restore failed')
  report['after']=fetch()
  # A forked responder connects to the same server. Its changes will also affect the parent.
  child=os.fork()
  if child==0:
   try:
    result=check(['bash',str(script),'try','cancel-price'])
    (tmp/'fork').write_text(result)
    os._exit(0)
   except BaseException:os._exit(2)
  assert os.waitpid(child,0)[1]==0
  report['childCancel']=json.loads((tmp/'fork').read_text().splitlines()[1])
  report['parentObserved']=json.loads(check(['bash',str(script),'inspect']))
  report['finalAction']=check(['bash',str(script),'try','commit-now'])
  save()
 finally:
  (tmp/'finish').touch()
  if (wd/'server.pid').exists() and (wd/'data/postmaster.pid').exists():
   assert (wd/'server.pid').read_text().strip()==(wd/'data/postmaster.pid').read_text().splitlines()[0]
   run(['pg_ctl','-D',str(wd/'data'),'-m','fast','stop'])
  if p.poll() is None:p.wait(timeout=10)
  save()
print(report.get('dump'),report.get('restore'),report.get('childCancel'))
