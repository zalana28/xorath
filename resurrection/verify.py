"""Reconstruct the evidence from JSON with the Python standard library only."""
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
if not __debug__:
    raise SystemExit("Verification requires assertions. Run without -O.")


def digest(value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(data).hexdigest()


def payments(prefix, quote, result):
    """Independently check the complete public workload after the live race."""
    gross, fee = quote
    assert 10000 <= gross <= 100000 and 1 <= fee <= 99
    t, ref, cents = prefix[0]
    new = [t, "settlement", gross - fee]
    inputs = [[t, ref, cents], [t, ref, cents+1], ["bravo", ref, cents], new, new]
    assert result["quote"] == quote and len(result["trace"]) == 5
    ledger = prefix.copy()
    valid = True
    for req, step, code in zip(inputs, result["trace"], [200, 409, 201, 201, 200]):
        assert step["input"] == req and step["before"] == digest(ledger)
        valid &= step["status"] == code
        assert step["status"] in [200, 409, 201]
        if step["status"] == 201:
            ledger.append(req)
        assert step["writes"] == int(step["status"] == 201)
        assert step["after"] == digest(ledger)
    assert result["rows"] == ledger and result["integrity"] == "ok"
    assert result["transaction"] is False
    return valid


def audit(folder, closed=True):
    read = lambda f: json.loads((folder / (f + ".json")).read_bytes())
    events = [json.loads(line) for line in (folder / "events.jsonl").read_text().splitlines()]
    records = lambda k: [e for e in events if e["kind"] == k]
    intent, raw, journal = read("intent"), read("cohort"), read("journal")
    state = journal["state"]
    job = intent["job"]
    n = len(job["plans"])
    assert 2 <= n <= 8
    assert events[0]["run"] == intent["run"] == raw["run"]
    assert state["cohort"] == digest(raw) and state["point"] == raw["point"]
    assert records("captured")[0]["point"] == raw["point"]
    assert raw["point"].startswith("pnt_") and raw["boot"].startswith("dsk_")
    assert raw["source"] == raw["origin"]["vm"] == raw["port"]["machine"] == raw["before"]["machine"]
    assert raw["before"]["phase"] == "parked" and raw["before"]["status"] == 200
    parked = raw["parked"]
    cp = parked["checkpoint"]
    prefix = raw["prefix"]
    assert parked["count"] == n and parked["phase"] == "parked"
    assert cp["transaction"] and cp["pending"] == len(prefix) == 64 and cp["queued"] == 4
    assert cp["dealer"] != parked["pid"] and cp["dealer"] > 0
    assert cp["prefix"] == digest(prefix) and job["prefix"] == prefix
    assert records("parked")[0]["checkpoint"] == cp
    cold = raw["restart"]
    assert cold["committed"] == 0 and cold["commitment"] == cp["quote"]
    assert digest(cold["replacement"]) != cp["quote"]
    assert len(cold["digests"]) == n
    branches = raw["branches"]
    assert len(branches) == len(records("branch")) == n
    assert [b["index"] for b in branches] == list(range(n))
    for attr in ["vm", "disk", "network"]:
        ids = [b[attr] for b in [raw["cold"], raw["origin"], *branches]]
        assert len(set(ids)) == n+2
    assert len({b["nonce"] for b in branches}) == n
    eligible, completed = [], []
    for b in branches:
        i = b["index"]
        if i == job.get("fail"):
            assert b["failure"] == "VM stopped before proposed"
            continue
        assert "failure" not in b
        p = b["reply"]
        assert p["index"] == i and p["machine"] == b["vm"] and p["nonce"] == b["nonce"]
        assert p["phase"] == "proposed" and p["source"] == raw["source"]
        assert p["pid"] == parked["pid"] == p["resumed_pid"] and p["checkpoint"] == cp
        assert digest(p["marker"]) == parked["commitment"]
        hooks = b["events"]
        assert [h["moment"] for h in hooks] == ["before-capture", "after-start-from-point"]
        assert hooks[0]["commitment"] == parked["commitment"] and hooks[1]["phase"] == "clone"
        assert p["receipt"] == digest(p["result"]) and cold["digests"][i] != p["receipt"]
        quote = p["result"]["quote"]
        assert digest(quote) == cp["quote"]
        if payments(prefix, quote, p["result"]):
            eligible.append(i)
        completed.append(i)
    d = state["decision"]
    assert eligible == d["eligible"]
    assert [r["index"] for r in d["rejected"]] == sorted(set(range(n)) - set(eligible))
    if closed:
        final = read("closed")
        assert int(final["rev"]) > int(journal["rev"])
        assert final["state"]["phase"] == "closed" and final["state"]["cohort"] == digest(raw)
        assert events[-1]["kind"] == "closed" and events[-1]["run"] == raw["run"]
        assert final["state"]["counts"] == events[-1]["counts"] == dict.fromkeys(
            ["machine", "point", "network", "disk", "port"], 0)
    if intent["scenario"] == "none":
        assert not eligible and d["winner"] is None and state["phase"] == "abstained"
        assert not records("effect") and not records("served")
        return dict(run=folder.name, branches=n, eligible=[], result="ABSTAIN")
    assert len(eligible) == (2 if intent["scenario"] == "chaos" else 1)
    if intent["scenario"] == "chaos":
        assert job["slow"] in eligible and branches[job["slow"]]["ms"] >= 2200
    selected = branches[min(eligible)]
    winner = selected["vm"]
    proof = selected["reply"]["receipt"]
    assert d["winner"] == dict(vm=winner, index=min(eligible), receipt=proof, nonce=selected["nonce"])
    assert state["phase"] == "serving" and state["port"] == raw["port"]
    transcript = read("transcript")
    assert len(transcript["digests"]) == n
    for i in completed:
        assert transcript["digests"][i] == branches[i]["reply"]["receipt"]
        original = branches[i]["reply"]["result"]["quote"]
        assert original[0]-original[1] != cold["replacement"][0]-cold["replacement"][1]
    assert records("served")[-1]["winner"] == winner
    statuses = [e["phase"] for e in records("record")]
    assert statuses == ["chosen","published","routed","pruned","written","serving"]
    target = dict(raw["port"], machine=winner)
    effects = lambda op: [e["result"] for e in records("effect") if e["op"] == op]
    for op in ["publish","route","prune","write","verify"]:
        assert state[op] == effects(op)[-1]
    for pub in effects("publish"):
        assert pub["machine"] == winner and pub["receipt"] == proof and pub["binds"] == 1
    for route in effects("route"):
        assert route["current"] == target
    assert effects("route")[0]["old"] == raw["source"]
    for prune in effects("prune"):
        assert prune["survivors"] == [winner] and winner not in prune["removed"]
    independent = read("independent-request")
    assert independent["rev"] == journal["rev"]
    assert independent["ts"] >= records("served")[-1]["ts"]
    expected = ["café","fresh-"+raw["run"],973]
    after = digest(selected["reply"]["result"]["rows"] + [expected])
    def check(p, status):
        assert p["input"] == [*expected[:2], 974 if status == 409 else 973]
        assert p["status"] == status and p["writes"] == int(status == 201)
        assert p["digest"] == after and p["rows"] == 67
        assert p["machine"] == winner and p["receipt"] == proof
    for j, p in enumerate(effects("write")):
        check(p, 201 if not j else 200)
    for result in [*effects("verify"), independent["result"]]:
        assert result["health"] == dict(status=200, phase="published", machine=winner, receipt=proof)
        assert result["survivors"] == [winner] and result["port"] == target
        check(result["retry"],200)
        check(result["conflict"],409)
    revisions = [int(e["rev"]) for e in events if e["kind"] in ("prepared","takeover","record")]
    assert revisions == sorted(set(revisions)) and revisions[-1] == int(journal["rev"])
    controllers = {e["epoch"]:e["pid"] for e in records("controller")}
    assert list(controllers) == list(range(1, state["epoch"] + 1))
    assert all(controllers[e["epoch"]] == e["pid"] for e in records("exit"))
    kills = [e for e in records("exit") if e["signal"] == "SIGKILL"]
    group_kill = (folder / "watchdog.json").exists()
    if group_kill:
        watch = read("watchdog")
        assert watch["signal"] == "SIGKILL" and watch["code"] is None
        assert watch["pid"] != watch["replacement"] and watch["ingress"] != 200
        assert watch["before"]["state"]["phase"] == "chosen"
        assert watch["before"]["state"]["decision"] == d
        assert watch["claim"] == records("record")[0]
        assert watch["before"]["rev"] == watch["claim"]["rev"]
        assert watch["after"] == journal and watch["lostAt"] <= watch["recoveredAt"]
        assert records("takeover")[1]["phase"] == "chosen"
    if intent["mode"] == "crash":
        assert [e["cut"] for e in kills] == ["prepared", "chosen", "publish:effect", "published",
            "route:effect", "routed", "prune:effect", "pruned", "write:effect", "written", "verify:effect", "serving"]
        assert [e["op"] for e in records("fenced")] == [
            "choose","publish","route","prune","write","verify","record","close","publish"]
        assert all(e["epoch"] > e["bound"] == 1 for e in records("fenced"))
        assert records("fenced")[-1]["claimed"] == records("fenced")[-1]["epoch"]
        assert effects("route")[1]["old"] == winner
        assert [e["op"] for e in records("effect")] == [op for op in
            ["publish","route","prune","write","verify"] for _ in range(2)]
    return dict(run=folder.name, branches=n, diskMatches=0, restored=len(completed),
                fullLogMatches=len(completed), eligible=eligible, winner=min(eligible),
                controllerKills=len(kills), groupKills=int(group_kill), fenced=len(records("fenced")), port=target["port"],
                payments=[201, 200, 409], result="SERVED")


if __name__ == "__main__":
    folders = [Path(p) for p in sys.argv[1:]] or sorted((HERE/"evidence").glob("*/intent.json"))
    assert folders
    for source in folders:
        folder = source.parent if source.is_file() else source
        print(json.dumps(audit(folder), ensure_ascii=False))
