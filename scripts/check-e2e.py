"""Recompute paired wall time, count distinct restores and validate T08 observations."""

import csv
import hashlib
import json
from datetime import datetime
from pathlib import Path
from statistics import median
import sys

if not __debug__:
    raise SystemExit("Run Python without -O")
base = Path(__file__).resolve().parents[1]
evidence = base / "evidence" / "e2e"
get = lambda f: json.loads((evidence / f).read_text())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()


def billing():
    meter = get("usage.json")
    assert meter["complete"] is True and meter["status"] == "deleted"
    assert meter["running_seconds"] > 0 and meter["currency"] == "usd"
    total = 0
    for item in ("vcpu", "ram_gib", "disk_gib"):
        units = meter[item + "_hours"]
        rate = meter["rates"][item + "_hour_micro"]
        assert units >= 0 and rate > 0
        total += units * rate
    assert meter["cost_micro"] > 0 and abs(total - meter["cost_micro"]) <= 3
    print(f"PASS Boxd benchmark host · deleted · USD {meter['cost_micro'] / 1e6:.6f}")


def access():
    data = get("t08.json")
    assert data["different_orgs"] and data["original_context"]
    assert data["owner_before"] == data["owner_after"] == "running"
    owner, foreign = data["tests"]
    assert all(r["revoked"] and r["list_ok"] for r in [owner, foreign])
    assert (
        owner["scope"] == "owner"
        and owner["listed"]
        and owner["direct_read"] == "running"
    )
    assert foreign["scope"] == "other" and not foreign["listed"]
    for route in ("id", "name"):
        entry = foreign["deny_by_" + route]
        assert entry["exit"] != 0 and entry["reason"] == "no machine"
    times = [
        datetime.fromisoformat(d)
        for d in [data["start"], owner["time"], foreign["time"], data["finish"]]
    ]
    assert times == sorted(times)
    tests = {e["what"]: e for e in get("controller.json")}
    app = tests["T08"]
    assert app["read"] == app["cancel"] == 404 and app["projectInjection"] == 422
    q = tests["T08 remaining budget"]
    assert q["quota"] == 409 and q["foreign"] == 422
    assert q["before"] == q["after"] and q["before"]["inventory"] == [0] * 4
    ledger = q["before"]["ledger"]
    assert ledger["held"] == 0 and not ledger["blocked"]
    assert ledger["cap"] >= q["cap"] >= q["cost"] > q["remaining"] >= 0
    assert q["remaining"] == q["cap"] - ledger["spent"]
    assert (
        tests["T09"]["afterRestart"]
        == tests["Double cancellation"]["afterRestart"]
        == [0] * 4
    )
    print(
        "PASS T08 · two orgs · owner and negative controls · unchanged ledger and inventory"
    )


original = get("../qa/virtax-benchmark-verified.json")["record"]
dataset = original["dataset"]
clean = original["result"]["runs"][0]["checksum"]
(runner,) = [r["binary"] for r in original["events"] if r["what"] == "Runner loaded"]
used = set()


def audit(seed, mode, export=False):
    record = get(f"{mode}-{seed}.json")["record"]
    result, events = record["result"], record["events"]
    assert record["version"] == "forkline-e2e-1" and record["platform"] == "virtax"
    assert record["dataset"] == dataset and result["seed"] == seed
    assert record["controller"]["runnerSource"] == sha(base / "native" / "engine.cpp")
    assert record["controller"]["lock"] == sha(base / "evidence/release/v3.0.lock")

    def items(what):
        return [e for e in events if e["what"] == what]

    assert items("Runner loaded")[0]["binary"] == runner
    assert (
        items("Inventory scope")[0]["session"]
        == events[-2]["session"]
        == "fl-" + record["id"]
    )
    assert (
        events[-2]["what"] == "Inventory empty"
        and events[-1]["what"] == "Execution resources released"
    )
    (stage,) = items("Input staged")
    assert stage["sha256"] == dataset and stage["bytes"] > 16_000_000
    if mode == "generated":
        assert (
            stage["medium"] == "validated-source"
            and result["source"] == "guest-generator"
        )
    else:
        assert stage["medium"] == "controller" and "source" not in result
    (pt,) = items("Point ready")
    assert pt["stage"] == "P0"
    (source,) = items("Cold start ready")
    forks = items("Fork ready")
    hooks = items("Guest hook confirmed")
    assert any(
        h["hook"] == "before-capture" and h["machine"] == source["machine"]
        for h in hooks
    )
    for machine in [source] + forks:
        for key in ("machine", "network", "disk"):
            assert machine[key] and machine[key] not in used
            used.add(machine[key])
    retired, snapshots = items("Trial retired"), items("E2E verified")
    assert len(result["rows"]) == len(forks) == len(retired) == len(snapshots) == 15
    expected = []
    for i in range(5):
        seq = ["A", "M1", "RAM"]
        if (seed == 220127) != bool(i % 2):
            seq.reverse()
        expected.extend((i + 1, k) for k in seq)
    rows = []
    for i, row in enumerate(result["rows"]):
        fork, end = forks[i], retired[i]
        assert expected[i] == (row["round"], row["arm"])
        assert (
            row["storage"]
            == end["storage"]
            == ("ram" if row["arm"] == "RAM" else "disk")
        )
        assert end["machine"] == fork["machine"] and end["sha256"] == dataset
        assert fork["from"] == pt["point"] and fork["marker"] == source["marker"]
        assert any(
            h["hook"] == "after-start-from-point"
            and h["stage"] == "P0"
            and h["machine"] == fork["machine"]
            for h in hooks
        )
        assert row["checksum"] == clean and all(
            snapshots[i][k] == v for k, v in row.items()
        )
        times = dict(
            readyMs=fork["readyMs"],
            **{k: end[k] for k in ["dispatchMs", "collectMs", "retireMs"]},
        )
        assert min(times.values()) > 0 and row["preflightMs"] > 0 and row["ms"] > 0
        assert row["wallMs"] >= sum(times.values()) + row["preflightMs"]
        rows.append(dict(**row, **times, machine=fork["machine"]))
    table = evidence / f"{mode}-{seed}.csv"
    if export:
        with table.open("w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
            w.writeheader()
            w.writerows(rows)
    with table.open(newline="") as f:
        values = list(csv.DictReader(f))
    assert values == [{k: str(v) for k, v in r.items()} for r in rows], (
        "Inconsistent E2E CSV"
    )
    # These four rejected prototypes mixed a relative total and an absolute
    # timestamp for cleanupMs. Detect this known defect, never use that field
    # as a timing. Check the trial clocks against independent event timestamps.
    assert result["setupMs"] > 0
    if result["cleanupMs"] < 0:
        print("KNOWN INVALID cleanupMs in exploratory run", record["id"], "· excluded")
    elapsed = (
        result["totalMs"] - result["setupMs"] - sum(float(r["wallMs"]) for r in values)
    )
    assert 0 <= elapsed < 1000
    assert abs(result["totalMs"] - events[-2]["elapsedMs"]) < 1000
    start = items("E2E start")
    assert len(start) == len(snapshots)
    for a, b in zip(start, snapshots):
        interval = (
            datetime.fromisoformat(b["at"]) - datetime.fromisoformat(a["at"])
        ).total_seconds() * 1000
        assert (a["arm"], a["round"]) == (b["arm"], b["round"])
        assert abs(interval - b["wallMs"]) < 100
    print(mode, seed, "campaign seconds", round(result["totalMs"] / 1000, 3))
    for baseline in ["M1", "A"]:
        gains = []
        for n in range(1, 6):
            times = {
                r["arm"]: float(r["wallMs"]) for r in values if int(r["round"]) == n
            }
            gains.append(100 * (1 - times["RAM"] / times[baseline]))
        gain, wins = median(gains), sum(x > 0 for x in gains)
        assert result["vs" + baseline] == dict(
            gain=gain, wins=wins, confirmed=gain >= 5 and wins >= 4
        )
        print(
            f"Staged vs {baseline} · {wins}/5 · median wall time reduction {gain:.3f}%"
        )


def batch(i, mode, folder=evidence):
    record = json.loads((folder / f"batch-{mode}-{i}.json").read_text())["record"]
    x = record["result"]
    assert record["version"] == "forkline-batch-1" and record["platform"] == "virtax"
    assert (
        x["kind"] == "batch"
        and x["batch"] == i
        and x["mode"] == mode
        and x["strategy"] == "M1"
    )
    events = record["events"]

    def names(s):
        return [e for e in events if e["what"] == s]

    assert (
        names("Runner loaded")[0]["binary"] == runner and record["dataset"] == dataset
    )
    assert record["controller"]["runnerSource"] == sha(base / "native/engine.cpp")
    assert record["controller"]["lock"] == sha(base / ("evidence/release/v3.0.lock" if folder == evidence else "package-lock.json"))
    (point,) = names("Point ready")
    assert point["stage"] == "P0"
    assert (
        names("Inventory scope")[0]["session"]
        == events[-2]["session"]
        == "fl-" + record["id"]
    )
    assert (
        events[-2]["what"] == "Inventory empty"
        and events[-1]["what"] == "Execution resources released"
    )
    forks, retired, confirmations = (
        names("Fork ready"),
        names("Trial retired"),
        names("Task verified"),
    )
    n = 10 if mode == "cold" else 20
    assert len(forks) == len(retired) == len(confirmations) == n
    (source,) = names("Cold start ready")
    for machine in [source] + forks:
        for key in ("machine", "network", "disk"):
            assert machine[key] and machine[key] not in used
            used.add(machine[key])
    assert {e["machine"] for e in retired} == {e["machine"] for e in forks}
    assert all(r["storage"] == "disk" and r["sha256"] == dataset for r in retired)
    for fork in forks:
        assert fork["from"] == point["point"] and fork["marker"] == source["marker"]
        assert any(
            e["machine"] == fork["machine"] and e["hook"] == "after-start-from-point"
            for e in names("Guest hook confirmed")
        )
    assert any(
        e["machine"] == source["machine"] and e["hook"] == "before-capture"
        for e in names("Guest hook confirmed")
    )
    widths = [g["width"] for g in x["groups"]]
    if mode == "pooled":
        assert widths == [2, 2]
    elif mode == "cold":
        assert widths == [[1], [2], [2], [1]][i - 1]
    else:
        assert widths == [
            w
            for j in range(5)
            for w in ([1, 2] if (j % 2 == 0) == (i == 1) else [2, 1])
        ]
    for j, g in enumerate(x["groups"]):
        assert g["sequence"] == j
        assert len(g["rows"]) == (2 if mode == "pairs" else 10)
        intervals = []
        for index, row in enumerate(g["rows"]):
            assert row["index"] == index and row["checksum"] == clean
            assert (
                0 < row["preflightMs"] < row["wallMs"] and 0 < row["ms"] < row["wallMs"]
            )
            (entry,) = [
                e for e in confirmations if (e["sequence"], e["index"]) == (j, index)
            ]
            assert all(entry[k] == v for k, v in row.items())
            t = row["startMs"]
            assert 0 <= t < t + row["wallMs"] <= g["elapsedMs"]
            intervals.append((t, t + row["wallMs"]))
        peak = max(sum(a <= t < b for a, b in intervals) for t, _ in intervals)
        assert peak == g["width"]
    assert x["setupMs"] > 0 and x["cleanupMs"] > 0
    assert (
        0
        <= x["totalMs"]
        - x["setupMs"]
        - x["cleanupMs"]
        - sum(g["elapsedMs"] for g in x["groups"])
        < 1000
    )
    assert abs(x["totalMs"] - events[-2]["elapsedMs"]) < 2000
    return x


def compare(export):
    table = evidence / "batch-times.csv"
    values = []
    for mode, n in [("pairs", 2), ("cold", 4), ("pooled", 1)]:
        runs = [batch(i, mode) for i in range(1, n + 1)]
        for x in runs:
            for g in x["groups"]:
                values.append(
                    dict(
                        mode=mode,
                        run=x["batch"],
                        group=g["sequence"],
                        width=g["width"],
                        tasks=len(g["rows"]),
                        group_ms=g["elapsedMs"],
                        run_setup_ms=x["setupMs"],
                        run_cleanup_ms=x["cleanupMs"],
                        run_total_ms=x["totalMs"],
                    )
                )
    if export:
        with table.open("w", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(values[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(values)
    with table.open(newline="") as f:
        actual = list(csv.DictReader(f))
    assert actual == [{k: str(v) for k, v in row.items()} for row in values], (
        "Batch CSV mismatch"
    )
    for i in [1, 2]:
        rows = [r for r in actual if r["mode"] == "pairs" and int(r["run"]) == i]
        gains = []
        for j in range(0, 10, 2):
            timing = {int(r["width"]): float(r["group_ms"]) for r in rows[j : j + 2]}
            gains.append(100 * (1 - timing[2] / timing[1]))
        wins = sum(g > 0 for g in gains)
        pct = median(gains)
        print(
            f"Paired groups {i} · {wins}/5 · median reduction {pct:.3f}% · confirmed {wins >= 4 and pct >= 5}"
        )
    cold = [float(r["run_total_ms"]) for r in actual if r["mode"] == "cold"]
    pooled = next(float(r["run_total_ms"]) for r in actual if r["mode"] == "pooled")
    for k, v in [
        ("sequential", cold[0] + cold[3]),
        ("separate parallel", cold[1] + cold[2]),
    ]:
        print(
            f"Pooled vs {k}: {v / 1000:.3f}s → {pooled / 1000:.3f}s · reduction {100 * (1 - pooled / v):.3f}%"
        )
    for a, b in [(0, 1), (3, 2)]:
        print(
            f"Cold run · {cold[a] / 1000:.3f}s → {cold[b] / 1000:.3f}s · reduction {100 * (1 - cold[b] / cold[a]):.3f}%"
        )


if __name__ == "__main__":
    export = "--export" in sys.argv
    if not export:
        manifest = {}
        for entry in (evidence / "SHA256SUMS").read_text().splitlines():
            digest, name = entry.split("  ", 1)
            assert Path(name).name == name and name not in manifest
            manifest[name] = digest
            assert sha(evidence / name) == digest, f"Changed E2E record {name}"
        assert set(manifest) == {
            p.name for p in evidence.iterdir() if p.suffix in (".json", ".txt", ".csv")
        }
        access()
        billing()
    for mode in ("e2e", "generated"):
        for seed in [731042, 220127]:
            audit(seed, mode, export)
    compare(export)


def championship():
    folder = base / "evidence/championship"
    report = json.loads((folder / "scope.json").read_text())
    assert report["users"] == 1 and report["ttl_seconds"] == 120
    assert len(report["tests"]) == 2
    assert len({v["fixture_sha256"] for v in report["tests"]}) == 2
    assert datetime.fromisoformat(report["finish"]) > datetime.fromisoformat(report["start"])
    index = {}
    for entry in (folder / "SHA256SUMS").read_text().splitlines():
        digest, name = entry.split("  ", 1)
        assert name not in index and (folder / name).resolve().is_relative_to(folder)
        assert sha(folder / name) == digest, f"Changed championship file {name}"
        index[name] = digest
    assert set(index) == {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file() and p.name != "SHA256SUMS"}
    distinct = set()
    for worker, row in zip("ab", report["tests"], strict=True):
        root = folder / worker
        assert row["owner_before"] == row["owner_after"] == "running"
        for key in ("foreign_id", "foreign_name"):
            assert row[key] == {"exit": 1, "reason": "no machine"}
        host = (root / "inventory.txt").read_text()
        assert row["fixture_sha256"] in host
        assert all("No " + kind + "." in host for kind in ("machines", "points", "networks", "disks"))
        assert "virtax_host" in host and "kvm_amd" in host and "8d23ae4870007834" in host
        order = ["pairs","cold","pooled"] if worker == "a" else ["pooled","cold","pairs"]
        end = None
        sets = {}
        for mode in order:
            sets[mode] = []
            for i in range(1, {"pairs":3, "cold":5, "pooled":2}[mode]):
                data = batch(i, mode, root)
                sets[mode].append(data)
                proof = json.loads((root / f"batch-{mode}-{i}.json").read_text())["record"]
                events = proof["events"]
                point, = (v["point"] for v in events if v["what"] == "Point ready")
                assert point and point not in distinct
                distinct.add(point)
                start = datetime.fromisoformat(events[0]["at"])
                assert end is None or start >= end
                end = datetime.fromisoformat(events[-1]["at"])
                assert end > start
        for run in sets["pairs"]:
            groups = run["groups"]
            gains = []
            for i in range(0,10,2):
                a,b = sorted(groups[i:i+2], key=lambda g:g["width"])
                gains.append(100 * (1 - b["elapsedMs"]/a["elapsedMs"]))
            print(worker, run["batch"], sum(g>0 for g in gains), "wins", round(median(gains),3), "% median reduction")
        cold = sets["cold"]
        serial = cold[0]["totalMs"] + cold[3]["totalMs"]
        pooled = sets["pooled"][0]["totalMs"]
        print(worker, "20 jobs", serial, pooled, round(100*(1-pooled/serial),3), "% reduction")
    print("PASS two machine scopes and 14 Points · 200 verified restores")


if __name__ == "__main__" and not export:
    championship()
