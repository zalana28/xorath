"""Separate read-only checks for the new runs, independent of the broker."""
from collections import Counter
import json
from pathlib import Path
import sys
from verify import audit, digest
from model import explore

ROOT=Path(__file__).parent/"drills"
def read(f):
    return json.loads(f.read_bytes())
def lines(f):
    return [json.loads(x) for x in f.read_text().splitlines()]

def verify_trial(root,item):
    name=item["name"]
    report=read(root/"winter"/(name+".json"))
    assert all(report[k]==v for k,v in item.items())
    assert report["counts"]==dict.fromkeys(["disk","machine","network","point","port"],0)
    f=root/name
    assert read(f/"closed.json")["state"]["counts"]==report["counts"]
    if not report["ok"]:
        assert "failure" in report or "cleanup" in report
        return False
    assert report["started"]<report["verified"]<=report["finished"]
    result=audit(f)
    raw=read(f/"cohort.json")
    journal=read(f/"journal.json")["state"]
    assert report["winner"]==journal["admission"]==raw["branches"][result["winner"]]["vm"]
    events=lines(f/"events.jsonl")
    watch=lines(f/"watch.jsonl")
    target,cut=item["target"],item["cut"]
    assert watch[-1]["code"]==0
    if target=="winner":
        retired,=[e for e in events if e["kind"]=="retired"]
        assert retired["phase"]==cut and retired["replacement"]==report["winner"]
        assert any(e["kind"]=="effect" and e["op"]=="publish" and e["result"]["machine"]==report["winner"]
                   and int(e["rev"])>int(retired["rev"]) for e in events)
    if target=="controller":
        assert any(e["kind"]=="exit" and e["signal"]=="SIGKILL" and e["cut"]==cut for e in events)
    if target=="broker":
        assert watch[0]["signal"]=="SIGKILL" and watch[-1]["operation"]=="resume"
        assert watch[0]["pid"]!=watch[-1]["pid"]
        prior=[e for e in events if e["ts"]<=watch[0]["ts"]][-1]
        observed=(prior["op"]+":effect" if prior["kind"]=="effect" else
                  prior["phase"] if prior["kind"]=="record" else prior["kind"])
        assert observed==cut
    if target=="etcd":
        assert report["signal"]=="SIGKILL" and report["first"]!=report["replacement"]
        assert report["started"]<report["lost"]<report["returned"]<report["verified"]
        assert (f/"paused").read_text()==(f/"resumed").read_text()==cut
    return True

def campaign(root):
    plan=read(root/"winter"/"plan.json")
    assert len(plan)==20 and Counter(t["target"] for t in plan)==dict.fromkeys(
        ["winner","controller","broker","etcd"],5)
    assert {x["name"] for x in plan}=={"winter-"+str(i) for i in range(20)}
    assert len({read(root/x["name"]/"intent.json")["run"] for x in plan})==20
    completed=[verify_trial(root,x) for x in plan]
    print("Verified",sum(completed),"of",len(completed),"trials with empty inventories")
    return sum(completed)

def benchmark(root):
    out=root/"import"
    upstream=lines(out/"upstream.jsonl")
    assert len(upstream)==6
    assert all(r["exit"]==1 and r["limitError"] and not r["raised"] for r in upstream[:5])
    assert upstream[-1]["rows"]==1000 and upstream[-1]["longest"]==160000 and upstream[-1]["exit"]==0
    vm=read(out/"result.json")
    assert read(out/"closed.json")==dict.fromkeys(["disk","machine","network","point","port"],0)
    p=vm["reply"]
    fixed=p["result"]
    cp=vm["parked"]["checkpoint"]
    assert cp["records"]==999 and cp["total"]==1000 and cp["transaction"]
    assert cp["worker"]==fixed["worker"]!=cp["pid"]==p["pid"]==p["resumed_pid"]
    assert p["receipt"]==digest(fixed) and digest(p["marker"])==vm["parked"]["commitment"]
    assert p["machine"]==vm["branch"]["vm"]!=vm["source"]==p["source"]
    assert vm["patch"]["limit"]==fixed["limit"]==262144
    assert [e["moment"] for e in vm["events"]]==["before-capture","after-start-from-point"]
    for data in [vm["controls"],lines(out/"linux.jsonl")[:5]]:
        assert [x["mode"] for x in data]==["reference","restart","replay","checkpoint","fork"]
        assert all(x["output"]==fixed["output"] and x["us"]>0 for x in data)
        assert data[-1]["cut"]["sameFile"] and data[-1]["cut"]["sameWorker"]
    assert fixed["output"]["rows"]==1000 and fixed["output"]["last"]==160000
    assert lines(out/"linux.jsonl")[-1]["mode"]=="criu"
    duration=(vm["captureMs"]+vm["resumeMs"])*1000
    assert duration>0
    print("CSV output",fixed["output"]["sha256"],"capture + resume",duration,"us")
    print("5x vs restart and full transformed replay",all(r["us"]>=5*duration for r in vm["controls"][1:3]))

def locked(root):
    f=root/"locked"
    result=read(f/"refusal.json")
    a,b=result["before"]["state"],result["after"]["state"]
    assert a["phase"]=="written" and b==dict(a,epoch=a["epoch"]+1)
    assert result["target"]==a["admission"]==a["exported"]["machine"]
    assert a["exported"]["digest"]==digest(a["exported"]["rows"])==a["write"]["digest"]
    assert len(a["exported"]["rows"])==67 and a["write"]["status"]==201
    assert {x["vm"]:x["phase"] for x in result["status"]}=={a["admission"]:"stopped",a["prune"]["reserve"]:"running"}
    assert [result[k]["status"] for k in ["initial","retry"]]==[1,1]
    assert read(f/"closed.json")["state"]["counts"]==dict.fromkeys(["disk","machine","network","point","port"],0)
    assert not any(e["kind"]=="retired" for e in lines(f/"events.jsonl"))
    print("After admission: standby refused twice, 67 rows exported")

def all_checks():
    print("Finite model", explore())
    locked(ROOT)
    count=campaign(ROOT)
    benchmark(ROOT)
    for name in ["classic","difficult","outage","empty","early"]:
        print(name,audit(ROOT/name)["result"])
    early=ROOT/"early"
    assert lines(early/"watch.jsonl")[0]["signal"]=="SIGKILL"
    rebuilt,=[e for e in lines(early/"events.jsonl") if e["kind"]=="rebuilt"]
    assert set(x[:4] for x in rebuilt["discarded"])=={"dsk_","mch_","net_"}
    assert count==read(ROOT/"summary.json")["passed"]
    assert (ROOT/"inventory.txt").read_text().splitlines()==[
        "No machines.","No disks.","No networks.","No points.","No public ports."]
    assert read(ROOT/"summary.json")["finalInventory"]==dict.fromkeys(["disk","machine","network","point","port"],0)

if __name__=="__main__":
    if len(sys.argv)==1: all_checks()
    else: campaign(Path(sys.argv[1]))
