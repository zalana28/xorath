"""CSV incident benchmark. One physical line per record, one writer, one compressor."""
import bz2
import csv
import hashlib
import json
import os
from pathlib import Path
import random
import socket
import sqlite3
import struct
import sys
import time

COUNT = 1000
LIMIT = 262144
def now():
    return time.perf_counter_ns()//1000

def make():
    rng=random.Random(48361)
    with open("sample.csv","w",newline="") as f:
        w=csv.writer(f)
        for n in range(COUNT):
            body=rng.randbytes(8192).hex() if n<COUNT-1 else "x"*160000
            w.writerow([n,body])

def compress(raw):
    packed=bz2.compress(raw)
    return [len(raw),len(packed),hashlib.sha256(packed).hexdigest()]

def worker():
    client,side=socket.socketpair()
    child=os.fork()
    if not child:
        client.close()
        try:
            while True:
                length=side.recv(4,socket.MSG_WAITALL)
                if not length: break
                size=struct.unpack("!I",length)[0]
                raw=side.recv(size,socket.MSG_WAITALL)
                if len(raw)!=size: break
                side.sendall(json.dumps([os.getpid(),*compress(raw)]).encode()+b"\n")
        finally:
            os._exit(0)
    side.close()
    return child,client

def connect(path):
    db=sqlite3.connect(path)
    db.execute("create table if not exists entries(id integer primary key,raw,packed,sha)")
    return db

def finish(db):
    db.commit()
    assert db.execute("pragma integrity_check").fetchone()==("ok",)
    rows=list(db.execute("select * from entries order by id"))
    db.close()
    return dict(rows=len(rows),last=rows[-1][1],sha256=hashlib.sha256(json.dumps(rows).encode()).hexdigest())

def insert(db,record):
    db.execute("insert into entries values (?,?,?,?)",record)

def consume(sock,line,expected):
    n,body=next(csv.reader([line.decode()]))
    raw=body.encode()
    sock.sendall(struct.pack("!I",len(raw))+raw)
    reply=bytearray()
    while not reply.endswith(b"\n"):
        chunk=sock.recv(128)
        if not chunk: raise EOFError("compressor exited")
        reply.extend(chunk)
    pid,*parts=json.loads(reply)
    assert pid==expected
    return [int(n),*parts]

def run(mode):
    if mode in ("point","probe","criu","fork","reference"):
        make()
    t=now()
    pid,sock=worker()
    # Each control starts a new worker. The Point keeps the original worker.
    path="prefix.db" if mode=="point" else mode+".db"
    if mode=="checkpoint": path="checkpoint.db"
    db=connect(path)
    with open("sample.csv","rb") as src:
        if mode in ("replay","checkpoint"):
            with open("progress.json") as f:
                offset=json.load(f)["offset"]
            if mode=="replay":
                with open("transformed.jsonl") as records:
                    for record in records: insert(db,json.loads(record))
            src.seek(offset)
        if mode in ("restart","reference","replay","checkpoint"):
            csv.field_size_limit(LIMIT)
        for n,line in enumerate(src):
            try:
                row=consume(sock,line,pid)
            except csv.Error as e:
                assert "field larger than field limit" in str(e) and n==COUNT-1
                assert db.in_transaction
                before=now()
                cp=dict(error=str(e),records=n,total=COUNT,worker=pid,pid=os.getpid(),
                        offset=src.tell()-len(line),transaction=db.in_transaction,prefixUs=before-t)
                if mode=="criu":
                    Path("paused.json").write_text(json.dumps(cp))
                    while not Path("go").exists(): time.sleep(.05)
                if mode=="fork":
                    # Child only inspects inherited descriptors. SQLite connections
                    # must never be used across fork by both processes.
                    proc=os.fork()
                    if proc==0:
                        csv.field_size_limit(LIMIT)
                        record=consume(sock,line,pid)
                        Path("fork.json").write_text(json.dumps(dict(worker=pid,child=os.getpid(),
                            file=os.stat(path).st_ino,tail=record,offset=src.tell())))
                        os._exit(0)
                    assert os.waitpid(proc,0)[1]==0
                    check=json.loads(Path("fork.json").read_text())
                    cp.update(child=check["child"],sameWorker=check["worker"]==pid,
                              sameFile=check["file"]==os.stat(path).st_ino)
                if mode=="point":
                    from vmfork import vmfork, win
                    index=vmfork(2,checkpoint=cp)
                    patch=json.loads(Path("repair.json").read_text())
                    assert patch["index"]==index
                    csv.field_size_limit(patch["limit"])
                else:
                    csv.field_size_limit(LIMIT)
                # Re-read the pending record held in memory. The source FD is at EOF.
                row=consume(sock,line,pid)
            insert(db,row)
            if mode=="reference" and n==COUNT-2:
                prefix=list(db.execute("select * from entries order by id"))
                started=now()
                with open("transformed.jsonl","w") as out:
                    for rec in prefix: out.write(json.dumps(rec)+"\n")
                    out.flush()
                    os.fsync(out.fileno())
                log_us=now()-started
                started=now()
                dest=connect("checkpoint.db")
                for rec in prefix: insert(dest,rec)
                dest.commit()
                dest.close()
                checkpoint_us=now()-started
                Path("progress.json").write_text(json.dumps(dict(offset=src.tell())))
    result=finish(db)
    sock.close()
    assert os.waitpid(pid,0)[1]==0
    elapsed=now()-t
    if mode=="point":
        win(dict(output=result,worker=pid,index=index,limit=patch["limit"]))
    info=dict(mode=mode,us=elapsed,output=result)
    if mode in ("criu","fork","probe"): info.update(cut=cp)
    if mode=="reference":
        info.update(logUs=log_us,checkpointUs=checkpoint_us,logBytes=os.stat("transformed.jsonl").st_size,
                    checkpointBytes=os.stat("checkpoint.db").st_size,inputBytes=os.stat("sample.csv").st_size)
    print(json.dumps(info),flush=True)

if __name__=="__main__":
    run(sys.argv[1] if len(sys.argv)>1 else "point")
