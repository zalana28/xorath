"""Run eight CRIU restores, each on its own physical copy in a private mount and PID namespace."""
from pathlib import Path
import subprocess as sp,os,json,shutil,time,tempfile,concurrent.futures,threading

root = Path.cwd().resolve()
bin = root/'isolated/unpack/usr/lib/postgresql/18/bin'
assert bin.is_dir() and os.getuid()!=0 and (root/'xq.sh').is_file()
lab = Path(tempfile.mkdtemp(dir=root/'isolated',prefix='fan-'))
tmp = lab/'base'
tmp.mkdir()
wd=tmp/'store'
env=dict(PATH=f'{bin}:/usr/bin:/bin:/usr/sbin',HOME=str(tmp),LC_ALL="C",XR_HOME=str(tmp),PGHOST=str(wd))
ops=['wait','cancel-worker','cancel-price','cancel-promo','commit-now','rollback-worker','cancel-waiters','cancel-migrations']
drop=['setpriv','--reuid='+str(os.getuid()),'--regid='+str(os.getgid()),'--clear-groups','env','-i',*[k+'='+v for k,v in env.items()]]
def run(args,wd=tmp,timeout=100):
    r=sp.run(args,cwd=wd,env=env,capture_output=True,text=True,timeout=timeout)
    if r.returncode:
        raise RuntimeError((r.stderr+' '+r.stdout)[-1000:])
    return r.stdout.strip()

def checkpoint():
    # Apply only the native launcher substitutions used in the v9.2 IPC control.
    body=(root/'xq.sh').read_text().replace('/usr/lib/postgresql/17/bin',str(bin)).replace('/var/lib/postgresql/xq',str(wd))
    for name in ('failed','xq.log','boot.'):
        body=body.replace('/tmp/'+name,str(tmp/name))
    body=body.replace('pg_ctl start -w -D "$PGDATA" -l "$dir/postgres.log"', '''postgres -D "$PGDATA" >postgres.log 2>&1 &
  echo "$!" >server.pid
  for i in {1..100};do if pg_isready -q;then break;fi;sleep 0.05;done''')
    body=body.replace('exec sleep infinity','while test ! -e "$XR_HOME/finish"; do sleep 1;done')
    body=body.replace("initdb -D","initdb -U postgres -D")
    # Each restored tree needs its own dynamic shared memory too.
    body=body.replace("shared_buffers='48MB'", "shared_buffers='48MB'\ndynamic_shared_memory_type=sysv")
    script=tmp/'native.sh'
    script.write_text('if test "$1" = origin;then echo $$ > "$XR_HOME/leader";fi\n'+body)
    with (tmp/'xq.log').open('w') as log:
        proc=sp.Popen(['sudo','-n','unshare','--ipc','--',*drop,'setsid','--wait','bash',str(script),'origin','20000','41'],cwd=tmp,env=env,stdin=sp.DEVNULL,stdout=log,stderr=log,start_new_session=True)
        try:
            for _ in range(800):
                if proc.poll()!=None: raise RuntimeError((tmp/'xq.log').read_text()[-480:])
                if (tmp/'boot.origin').exists():break
                time.sleep(.1)
            report['source']=run(['bash',str(script),'snapshot'])
            leader=(tmp/'leader').read_text().strip()
            assert leader.isdigit() and str(script).encode() in Path('/proc',leader,'cmdline').read_bytes()
            images=lab/'dump'
            images.mkdir()
            start=time.monotonic()
            run(['sudo','-n','criu','dump','--shell-job','--file-locks','-D',str(images),'-o','dump.log','-t',leader])
            report['dumpMs']=round(1000*(time.monotonic()-start))
            proc.wait(timeout=15)
        finally:
            if proc.poll() is None:
                (tmp/'finish').touch()
                if (wd/'data/postmaster.pid').exists():
                    run(['pg_ctl','-D',str(wd/'data'),'-m','fast','stop'])
                proc.wait(timeout=12)

# Each PID namespace ends with its supervisor. No host PID is signalled.
script=r'''set -euo pipefail
base=$1
branch=$2
op=$3
barrier=$4
shift 4
mount --make-rprivate /
mount --bind "$branch/fs" "$base"
cd "$base"
criu restore --shell-job --file-locks --restore-detached -D "$branch/dump" -o restore.log || { tail -10 "$branch/dump/restore.log" >&2; exit 1; }
"$@" bash "$base/native.sh" snapshot >"$branch/before"
touch "$branch/up"
for i in {1..900}; do
  if test -f "$barrier";then break;fi
  sleep .05
done
test -f "$barrier"
"$@" bash "$base/native.sh" try "$op" >"$branch/result"
if test "$op" = cancel-migrations;then "$@" bash "$base/native.sh" probe >"$branch/probe";fi
'''
def clock():return round((time.monotonic()-start)*1000)
def restore(i):
    b=lab/str(i)
    b.mkdir()
    info={'op':ops[i],'startMs':clock()}
    try:
        shutil.copytree(tmp,b/'fs',symlinks=True,ignore=shutil.ignore_patterns('.s.PGSQL.5432'))
        run(['sudo','-n','cp','-a',str(lab/'dump'),str(b/'dump')])
        info['copiedMs']=clock()
        run(['sudo','-n','unshare','--mount','--pid','--fork','--mount-proc','--','bash','-c',script,'branch',str(tmp),str(b),ops[i],str(lab/'go'),*drop],lab)
    except Exception as e:
        info['error']=str(e).replace(str(lab),'$LAB')[-1000:]
        (b/'error').touch()
    for key in ('before','result','probe'):
        if (b/key).exists():info[key]=(b/key).read_text().strip()
    info['endMs']=clock()
    return info

report={'engine':run(['postgres','--version']),'criu':run(['criu','--version']),'kernel':os.uname().release}
checkpoint()
start=time.monotonic()
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    jobs=[pool.submit(restore,i) for i in range(8)]
    while clock()<40000 and not all(j.done() or (lab/str(i)/'up').exists() for i,j in enumerate(jobs)):
        time.sleep(.03)
    report['ready']=sum((lab/str(i)/'up').exists() for i in range(8))
    report['releaseMs']=clock()
    (lab/'go').touch()
    report['branches']=[j.result() for j in jobs]
report['elapsedMs']=clock()+report['dumpMs']
target=root/'runs'/('fanout-'+lab.name+'.json')
target.write_text(json.dumps(report,indent=2)+'\n')
print(target.name,report['ready'],report['elapsedMs'],[x.get('error','ok')[-140:] for x in report['branches']])
