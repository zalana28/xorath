"""Linux controls in fresh directories. CRIU only targets the child started here."""
import json,os,shutil,subprocess,sys,tempfile,time
from pathlib import Path

script=str(Path(__file__).resolve().with_name("import_job.py"))
def main():
    with tempfile.TemporaryDirectory() as tmp:
        os.chdir(tmp)
        for mode in ("reference","restart","replay","checkpoint","fork"):
            r=json.loads(subprocess.check_output([sys.executable,"-B",script,mode]))
            if mode=="reference": expected=r["output"]
            assert expected==r["output"]
            print(json.dumps(r),flush=True)
        with open("job.log","wb") as log:
            proc=subprocess.Popen([sys.executable,"-B",script,"criu"],stdin=subprocess.DEVNULL,
                                  stdout=log,stderr=log,start_new_session=True)
            try:
                end=time.monotonic()+90
                while not Path("paused.json").exists():
                    assert proc.poll() is None and time.monotonic()<end
                    time.sleep(.05)
                tool=shutil.which("criu")
                assert tool
                Path("images").mkdir()
                start=time.monotonic()
                r=subprocess.run([tool,"dump","-t",str(proc.pid),"-D","images","--leave-running","--shell-job",
                                  "--log-file","dump.log"],text=True,capture_output=True,timeout=60)
                note=Path("images/dump.log")
                errors=[s for s in (note.read_text() if note.exists() else r.stderr).splitlines() if "Error" in s]
                print(json.dumps(dict(mode="criu",exit=r.returncode,dumpUs=int((time.monotonic()-start)*1e6),
                    version=subprocess.check_output([tool,"--version"],text=True).strip(),errors=errors[-5:],
                    diskFiles=["sample.csv","criu.db","criu.db-journal"],restoreTested=False)),flush=True)
            finally:
                Path("go").touch()
                assert proc.wait(timeout=15)==0
if __name__=="__main__": main()
