"""Exercise csvkit issue #812 with a generated final field, no private input."""
import csv
import json
import sqlite3
import subprocess
import tempfile
import time
from pathlib import Path

def probe():
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        path=root/"sample.csv"
        with path.open("w",newline="") as stream:
            writer=csv.writer(stream)
            writer.writerow(["id","text"])
            for n in range(1000):
                writer.writerow([n, "text," + str(n) if n<999 else "x" * 160000])
        version=subprocess.check_output(["csvsql","--version"],text=True).strip()
        for i in range(6):
            database=root/f"{i}.db"
            t=time.monotonic()
            r=subprocess.run(["csvsql","--db","sqlite:///"+str(database),"--insert","--no-inference",
                              *(["-z","262144"] if i==5 else []),str(path)],capture_output=True,text=True)
            error=r.returncode==1 and "FieldSizeLimitError:" in r.stderr and "131072 characters on line 1001" in r.stderr
            record=dict(csvkit=version,attempt=i+1,ms=round(1000*(time.monotonic()-t)),exit=r.returncode,limitError=error,raised=i==5)
            if i==5 and not r.returncode:
                with sqlite3.connect(database) as db:
                    record["rows"],record["longest"]=db.execute("select count(*),max(length(text)) from sample").fetchone()
                assert record["rows"]==1000 and record["longest"]==160000
            print(json.dumps(record),flush=True)
            if i<5 and not error:
                print(r.stderr[:220])
                raise RuntimeError("upstream limit failure did not reproduce")
            if i==5: assert not r.returncode
if __name__=="__main__":
    probe()
