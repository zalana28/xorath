"""Offline verification of recorded facts. No SDK, cloud access or project JS."""

from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from statistics import median
import argparse
import hashlib
import json
import math
import re

ROOT = Path(__file__).resolve().parent
PROOF = ROOT / "evidence"
NAMES = ["worker", "feed_a", "feed_b", "coupon", "buyer", "rival"]
EMPTY = dict(machine=0, point=0, disk=0, network=0, port=0)
INVENTORY = ["No machines.", "No disks.", "No networks.", "No points.", "No public ports."]
OFFERS = dict(
    unique=[12, 25, 7],
    pair=[12, 13, 7],
    triple=[12, 6, 7],
    coupon=[18, 12, 7],
    ambiguous=[25, 25, 7],
    impossible=[12, 12, 7],
)


def check(condition, why):
    if not condition:
        raise ValueError(why)


def unique_keys(pairs):
    data = dict(pairs)
    check(len(data) == len(pairs), "duplicate JSON keys")
    return data


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique_keys)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def one(rows, why):
    rows = list(rows)
    check(len(rows) == 1, f"{why} ({len(rows)} found)")
    return rows[0]


def ident(text, kind):
    check(isinstance(text, str) and re.fullmatch(kind + r"_[a-z0-9]{20}", text), f"bad {kind} ID")


def source(cut, timed=False):
    db = cut["db"]
    check(
        str(db["id"]).isdigit() and db["start"] and db["engine"].startswith("PostgreSQL 17."), "PG identity"
    )
    people = {s["name"]: s for s in db["sessions"]}
    check(len(db["sessions"]) == 6 and set(people) == set(NAMES), "six participants")
    pids, xids = [], set()
    for i, name in enumerate(NAMES):
        s = people[name]
        check(
            s["pid"] > 0 and s["pid"] not in pids and s["xid"].isdigit() and s["xid"] not in xids,
            "session IDs",
        )
        check(s["txn"] and s["started"] and s["blocks"] == sorted(pids), "lock queue")
        check(s["granted"] is (i == 0), "grant")
        if i:
            check(
                s["mode"] == "AccessExclusiveLock"
                and s["since"]
                and s["event"] == "relation"
                and s["state"] == "active"
                and s["request"] == "LOCK TABLE inventory IN ACCESS EXCLUSIVE MODE;",
                "waiter",
            )
        else:
            check(s["mode"] == "AccessShareLock" and not s["since"], "writer lock")
            if timed:
                check(s["event"] == "PgSleep" and s["state"] == "active", "legacy writer")
            else:
                check(
                    s["event"] == "ClientRead"
                    and s["state"] == "idle in transaction"
                    and "INSERT INTO ranking" in s["request"],
                    "unfinished writer",
                )
        pids.append(s["pid"])
        xids.add(s["xid"])
    sockets = [re.fullmatch(r"(\w+) (\d+) socket:\[(\d+)\]\s*", x) for x in cut["sockets"]]
    check(
        all(sockets)
        and [s[1] for s in sockets] == NAMES
        and len({s[3] for s in sockets}) == len({s[2] for s in sockets}) == 6,
        "guest Unix sockets",
    )
    return people


def checkout(job, state, timed=False):
    cut = state["cut"]
    people = source(cut, timed)
    check(job["intent"] == dict(sku=41, cents=7606, ref="buyer"), "quote")
    check(
        job["offers"] == OFFERS[job["fixture"]] and sorted(job["actions"]) == list(range(8)),
        "intervention space",
    )
    ok = []
    for r, mask in zip(state["completed"], job["actions"]):
        o = r["observation"]
        check(o["before"] == cut, "SQL cut or socket differed")
        price = max(7601, 7631 - sum(v for bit, v in enumerate(job["offers"]) if mask & (1 << bit)))
        check(
            o["buyer"] == dict(pid=people["buyer"]["pid"], ref="buyer", status="sold", cents=price),
            "sale price",
        )
        check(
            o["rival"] == dict(pid=people["rival"]["pid"], ref="rival", status="sold-out", cents=None),
            "rival",
        )
        expected = dict(
            units=0,
            price=price,
            coupons=int(bool(mask & 4)),
            orders=[dict(ref="buyer", sku=41, cents=price)],
            ranked=20000,
            wrong=0,
            writer=people["worker"]["xid"],
            writers=1,
        )
        check(o["ledger"] == expected, "wrong private order, ranking, writer or balance")
        ok.append(price == 7606)
    if "receipt" in state:
        receipt = state["receipt"]
        check(receipt["ledger"] == dict(orders=1, total=7606, units=0), "guest count after probes")
        for status in ("retry", "conflict"):
            row = receipt[status]
            check(
                row["pid"] > 0 and row == dict(pid=row["pid"], status=status, ref="buyer", cents=7606),
                "guest " + status,
            )
    return ok


def migration(job, state):
    cut = state["cut"]
    check(
        cut["cluster"].isdigit() and cut["start"] and cut["engine"].startswith("PostgreSQL 17."),
        "migration cluster",
    )
    check(
        cut["xid"].isdigit()
        and cut["pid"]
        and cut["txn"]
        and cut["state"] == "idle in transaction"
        and cut["mode"] == "RowExclusiveLock"
        and cut["granted"]
        and cut["lastVisible"] is False
        and cut["logRows"] == cut["visible"] == 19999,
        "uncommitted price batch",
    )
    check(
        job["intent"] == {"ref": "price-v2", "to": "numeric(12,2)", "cents": -170000, "rows": 20000},
        "migration intent",
    )
    check(sorted(job["actions"]) == ["exact", "scale", "truncate"], "migration strategies")
    raw = [(i - 10001) * 17 for i in range(1, 20001)]
    ok = []
    for r, action in zip(state["completed"], job["actions"]):
        o = r["observation"]
        check(o["before"] == cut, "migration changed cut")
        if action == "exact":
            actual = raw
        elif action == "scale":
            actual = [int((Decimal(v) / 10).quantize(Decimal(1), rounding=ROUND_HALF_UP)) for v in raw]
        else:
            actual = [int(v / 100) * 100 for v in raw]
        n = sum(a != b for a, b in zip(actual, raw))
        expected = dict(
            format="numeric(12,2)",
            rows=20000,
            expected=20000,
            missing=0,
            mismatches=n,
            sourceCents=sum(raw),
            migratedCents=sum(actual),
            writer=cut["xid"],
            lastCents=actual[-1],
            bounds=[1, 20000],
            invalidSource=0,
        )
        check(o["audit"] == expected, "row-level migration audit")
        ok.append(n == 0)
    check(state["receipt"]["audit"] == state["selected"]["observation"]["audit"], "migration approval")
    return ok


def compare_disk(state, control):
    vm, cold, db = control["vm"], control["actual"], state["cut"]["db"]
    check(
        vm["from"] == state["point"]["id"]
        and control["boot"] == state["point"]["boot"]
        and vm["diskOnly"]
        and vm["on"] == "worker-b"
        and vm["role"] == "cold"
        and control["ms"] > 0,
        "disk twin lineage",
    )
    check(
        vm["disk"]
        not in {
            state["point"]["boot"],
            state["source"]["disk"],
            *(r["vm"]["disk"] for r in state["completed"]),
        },
        "disk twin is not a separate copy",
    )
    check(
        cold["id"] == db["id"] and cold["engine"] == db["engine"] and cold["start"] != db["start"],
        "cold postmaster",
    )
    check(
        cold["ready"] is True
        and cold["sessions"] == cold["locks"] == cold["ranked"] == cold["orders"] == 0
        and cold["units"] == 1
        and cold["cents"] == 7631,
        "cold SQL evidence",
    )
    text = "\n".join(control["log"])
    check(
        "database system was interrupted" in text and "database system is ready" in text, "WAL recovery log"
    )


def rows(events, name):
    return [p for p in events if p["event"] == name]


def only(events, name):
    return one(rows(events, name), name)


def verify_cut(state, job, ev):
    begin = state["source"]
    point = state["point"]
    proof = state["proof"]
    ident(begin["id"], "mch")
    ident(point["id"], "pnt")
    ident(point["boot"], "dsk")
    check(begin["role"] == "origin" and begin["on"] == job["source"] and not begin["from"], "wrong source")
    check(
        point["of"] == begin["id"] and all(proof[k] == point[k] for k in ("id", "of", "boot")),
        "point lineage",
    )
    check(proof["ready"] is True and job["destination"] in proof["pinned"]["on"], "unconfirmed pin")
    check(
        state["frozen"]["id"] == begin["id"]
        and state["frozen"]["on"] == job["source"]
        and state["frozen"]["to"] == "paused",
        "origin not retained",
    )
    check(
        any(e["vm"] == begin and e["cut"] == state["cut"] for e in rows(ev, "source")), "source attestation"
    )
    check(any(e["point"] == point for e in rows(ev, "captured")), "capture receipt")
    check(
        any(e["proof"] == proof and e["frozen"] == state["frozen"] for e in rows(ev, "safe")),
        "missing readiness event",
    )
    completed = state["completed"]
    check([r["slot"] for r in completed] == list(range(len(job["actions"]))), "missing or duplicate slot")
    guests, disks, nets = {begin["id"]}, {begin["disk"], point["boot"]}, {begin["network"]}
    for row in completed:
        v = row["vm"]
        for k, prefix, col in (("id", "mch", guests), ("disk", "dsk", disks), ("network", "net", nets)):
            ident(v[k], prefix)
            check(v[k] not in col, "shared guest resource")
            col.add(v[k])
        check(
            v["on"] == job["destination"] and v["from"] == point["id"] and not v["diskOnly"], "arm placement"
        )
        for name in ("vm-running", "branch-ready"):
            one(
                (r for r in rows(ev, name) if r["vm"] == v and r["slot"] == row["slot"]), "unobserved " + name
            )
        one(
            (
                r
                for r in ev
                if r["event"] in ("partial", "collected") and r["vm"] == v and r["slot"] == row["slot"]
            ),
            "unobserved completion",
        )
    return guests


def verify_choice(s, ok, ev):
    count = sum(ok)
    pick = None if count != 1 else ok.index(True)
    reason = "unique" if count == 1 else "ambiguous" if count else "impossible"
    check(s["choice"] == dict(ok=ok, pick=pick, reason=reason), "selector mismatch")
    if count != 1:
        check(s["result"] == reason and "selected" not in s and "receipt" not in s, "unsafe selection")
        return
    win = s["selected"]
    r = s["completed"][pick]
    check(win["slot"] == pick and win["observation"] == r["observation"], "winner drift")
    if win["vm"] != r["vm"]:
        replacement = win["vm"]
        check(
            replacement["id"] not in [v["vm"]["id"] for v in s["completed"]]
            and replacement["from"] == s["point"]["id"]
            and replacement["on"] == r["vm"]["on"]
            and not replacement["diskOnly"],
            "winner was not replaced",
        )
        one(
            (
                x
                for x in rows(ev, "replayed")
                if x["vm"] == replacement and x["old"] == r["vm"] and x["slot"] == pick
            ),
            "missing winner replay",
        )
        check(
            any(t["vm"] == replacement and t["replacement"] for t in rows(ev, "branch-ready")),
            "unverified replay",
        )
    check(
        s["receipt"]["writer"] == win["vm"]["id"] and any(t["vm"] == win["vm"] for t in rows(ev, "checked")),
        "unverified writer",
    )
    if s["version"] != 1 or s["price"] != s["intent"]["cents"]:
        check(s["result"] == "drift" and only(ev, "requote")["cents"] == s["price"], "price change ignored")
    else:
        check(s["result"] == "accepted", "valid order did not complete")


def http(envelope, s, ev, extra=False):
    accepted = bool(s["order"])
    first, retry = envelope["initial"], envelope["retry"]
    check(len(envelope) == 4 and retry["status"] == (200 if accepted else 422), "retry outcome")
    check(first["status"] in ((200, 201) if accepted else (422,)), "unexpected first response")
    body = s["order"][0] if accepted else dict(reason=s["result"])
    check(first["body"] == retry["body"] == body, "acknowledged response changed")
    for name in ("conflict", "rival"):
        check(
            envelope[name]["status"] == 409 and envelope[name]["body"] == dict(reason="conflict"),
            "conflict accepted",
        )
    observed = [{k: v for k, v in e.items() if k not in ("event", "at")} for e in rows(ev, "http")]
    replies = [envelope[k] for k in ("initial", "retry", "conflict", "rival")]
    if extra:
        check(observed[-4:] == replies, "missing repeat responses")
    else:
        check(
            any(observed[i : i + 4] == replies for i in range(len(observed) - 3)),
            "HTTP transcript disagreement",
        )
    for e in observed:
        check(e["status"] in (0, 200, 201, 409, 422, 503), "unexplained response")
        if e["status"] in (200, 201):
            check(accepted and e["body"] == body, "non-unique public success")


def verify_common(d):
    job, ledger, ev = d["job"], d["ledger"], d["events"]
    key = job["run"]
    s = ledger["state"]
    check(s["schema"] == 10 and s["request"] == key and s["intent"] == job["intent"], "request identity")
    check(
        s["contract"] == {k: job[k] for k in ("recipe", "offers", "actions", "source", "destination")},
        "contract changed",
    )
    check(
        s["phase"] == "done" and s["epoch"] > 0 and ev[-1]["event"] == "complete" and not rows(ev, "failure"),
        "non-terminal trace",
    )
    check(ev[-1]["rev"] == ledger["rev"] and ev[-1]["result"] == s["result"], "trace head")
    check(d["closed"] == EMPTY and len(d["transfer"]) == 64, "missing teardown or transfer")
    check(all(b["at"] >= a["at"] for a, b in zip(ev, ev[1:])), "witness clock order")
    check(len(s["order"]) <= 1 and len(s["order"]) + s["units"] == 1, "order cardinality")
    check(len(rows(ev, "committed")) == len(s["order"]), "commit count")
    owners = rows(ev, "owner")
    check(
        [x["epoch"] for x in owners] == list(range(1, s["epoch"] + 1)) and owners[-1]["host"] == s["host"],
        "owner generation",
    )
    for r in owners:
        check(int(r["rev"]) > int(r["prior"]), "owner revision")
    if s["result"] == "source-unavailable":
        check(
            d["plan"]["when"] == "source" and not s["completed"] and "selected" not in s,
            "unexpected loss before safety",
        )
    else:
        verify_cut(s, job, ev)
        if job["recipe"] == "checkout":
            ok = checkout(job, s)
        else:
            check(job["recipe"] == "migration", "unknown recipe")
            ok = migration(job, s)
        verify_choice(s, ok, ev)
    if s["order"]:
        order = {**job["intent"], "id": key, "writer": s["receipt"]["writer"]}
        c = only(ev, "committed")
        check(
            s["order"] == [order]
            and s["result"] == "accepted"
            and s["committedEpoch"] == s["epoch"] == c["epoch"]
            and c["rev"] == ledger["rev"]
            and c["order"] == order
            and c["vm"] == s["selected"]["vm"],
            "stale or duplicate delivery",
        )
        check(
            not rows(ev, "refused")
            and all(e["at"] >= c["at"] for e in rows(ev, "http") if e["status"] in (200, 201)),
            "response before commit",
        )
    else:
        check(
            s["result"] in ("source-unavailable", "ambiguous", "impossible", "drift")
            and only(ev, "refused")["rev"] == ledger["rev"]
            and "committedEpoch" not in s,
            "refusal not durable",
        )
    http(d["external"], s, ev)
    return s


def fault(d, s):
    p, ev = d["plan"], d["events"]
    check(
        s["result"] == "accepted" and s["contract"]["source"] == s["contract"]["destination"] == "worker-0",
        "process cohort",
    )
    inj = only(ev, "inject")
    victim = p["victim"]
    check(inj["victim"] == victim and inj["when"] == p["when"] and p["seed"] == 20261226, "wrong fault")
    start = ev.index(inj)
    prior = ev[:start]
    point = one((x for x in prior if x.get("seq") == inj["seq"] and x["event"] == p["when"]), "wrong window")
    check(p["op"] is None or point.get("op") == p["op"], "dispatch")
    check(p["slot"] is None or point.get("slot") == p["slot"], "wrong slot")
    check(inj["at"] - point["at"] >= p["delay"] - 2, "early injection")
    after = ev[start + 1 :]
    if victim in ("broker", "controller"):
        key = "broker" if victim == "broker" else "pid"
        expected = point["broker"] if victim == "broker" else rows(prior, "dispatch")[-1]["pid"]
        killed = one(
            (x for x in rows(after, victim + "-exit") if x["signal"] == "SIGKILL"), "no process exit"
        )
        check(expected == inj["pid"] == killed[key], "wrong process")
        launches = rows(after, "listening" if victim == "broker" else "controller-start")
        check(any(x[key] != expected for x in launches), "no new process")
        if victim == "broker":
            check(
                len(rows(after, "restart")) == 1 and rows(after, "http")[0]["status"] == 0,
                "no broken request",
            )
            if p["when"] in ("committed", "before-reply"):
                check(
                    only(prior, "committed")["rev"] == d["ledger"]["rev"] and not rows(after, "owner"),
                    "terminal replay",
                )
            else:
                check(s["epoch"] == 2 and only(after, "reconciled")["epoch"] == 2, "no durable takeover")
    else:
        check(victim in ("winner", "branch"), "unknown fault target")
        stop = only(after, "interrupted")
        check(
            stop["from"] == "running"
            and stop["to"] == "stopped"
            and stop["id"] == inj["vm"] == point["vm"]["id"],
            "wrong VM",
        )
        if victim == "branch":
            slot = p["slot"]
            check(
                any(x["vm"]["id"] == stop["id"] and x["slot"] == slot for x in rows(after, "branch-lost")),
                "branch was not lost",
            )
            check(s["completed"][slot]["vm"]["id"] != stop["id"], "branch was not replaced")
        elif p["when"] == "committed":
            check(only(prior, "committed")["order"]["writer"] == stop["id"], "different committed VM")
        else:
            check(
                only(after, "winner-lost")["vm"]["id"] == stop["id"]
                and only(after, "replayed")["vm"]["id"] == s["order"][0]["writer"] != stop["id"],
                "winner was not replayed",
            )
    return next(x["at"] for x in rows(after, "http") if x["status"] in (200, 201)) - inj["at"]


def fence(d, s):
    ev, f = d["events"], d["fence"]
    old = one((x for x in rows(ev, "precommit") if x["host"] == "a"), "old precommit")
    new = one((x for x in rows(ev, "owner") if x["host"] == "b"), "new owner")
    check(old["epoch"] == 1 and new["epoch"] == 2 and new["prior"] == old["rev"] == f["old"], "takeover")
    check(s["committedEpoch"] == 2 and s["host"] == "b", "only replacement may commit")
    reads = [(x["node"], x["code"]) for x in rows(ev, "consensus-read")]
    check(
        reads[:4] == [("a", "linearizable"), ("a", "timeout"), ("b", "linearizable"), ("c", "linearizable")]
        and reads[-1] == ("a", "linearizable"),
        "quorum witness",
    )
    pause = only(ev, "paused")
    resume = only(ev, "resumed")
    check(
        pause["member"] == resume["member"] == "a"
        and pause["observed"] == "frozen"
        and resume["observed"] == "running",
        "local journal process was not resumed",
    )
    stale = only(ev, "old-write-rejected")
    error = only(ev, "broker-error")
    check(
        stale["broker"] == error["broker"] == old["broker"]
        and error["host"] == "a"
        and "journal revision changed" in error["message"],
        "original broker was not fenced",
    )
    check(
        f["rejected"]["status"] == 503
        and rows(ev, "http")[0]["status"] == 503
        and f["rejected"]["host"] == "a",
        "old HTTP outcome",
    )
    check(
        f["old"] == stale["oldRev"]
        and f["took"] == f["unchanged"] == stale["currentRev"]
        and f["final"] == d["ledger"]["rev"]
        and int(f["took"]) > int(f["old"]),
        "journal changed during stale write",
    )
    check(
        ev.index(old)
        < ev.index(pause)
        < ev.index(new)
        < ev.index(resume)
        < ev.index(error)
        < ev.index(stale),
        "fence event order",
    )
    check(d["plan"]["window"] == stale["window"] == f["window"], "window mismatch")
    commit = only(ev, "committed")
    if f["window"] == "before":
        check(f["took"] == new["rev"] and ev.index(stale) < ev.index(commit), "expected stale before commit")
    else:
        check(
            f["window"] == "after" and f["took"] == commit["rev"] and ev.index(commit) < ev.index(resume),
            "expected stale after commit",
        )


def host(d, s):
    ev, b, when = d["events"], d["barrier"], d["plan"]["when"]
    held = only(ev, "hold-for-removal")
    check(
        b["state"]["host"] == "a"
        and b["state"]["epoch"] == 1
        and b["when"] == held["when"] == when
        and b["rev"] == held["rev"]
        and b["state"]["request"] == s["request"],
        "deletion checkpoint",
    )
    check(
        sorted((x["name"], x["health"]) for x in b["workers"])
        == [("worker-a", "alive"), ("worker-b", "alive")],
        "unhealthy setup",
    )
    check(
        d["survivors"]["b"] == "alive" and d["survivors"]["afterControl"] == "dead",
        "dead worker not confirmed",
    )
    if when == "source":
        check(
            b["state"]["phase"] == "requested"
            and not b["state"]["order"]
            and "point" not in b["state"]
            and s["result"] == "source-unavailable"
            and s["epoch"] == 2
            and s["host"] == "b",
            "pre-safety decision",
        )
        check(only(ev, "source")["vm"]["on"] == "worker-a" and not rows(ev, "captured"), "missing original")
    else:
        check(
            s["source"]["on"] == "worker-a" and s["proof"]["pinned"]["on"] == ["worker-b"], "cross-worker pin"
        )
        for k in ("point", "cut", "proof", "frozen", "source"):
            check(b["state"][k] == s[k], "different source state after removal")
        check(all(r["vm"]["on"] == "worker-b" for r in s["completed"]), "wrong destination")
        check(s["result"] == "accepted", "host loss did not complete")
        compare_disk(s, d["control"])
    delivered = rows(ev, "http")
    if when == "safe":
        check(
            b["state"]["phase"] == "safe"
            and not b["state"]["completed"]
            and b["state"]["units"] == 1
            and not b["state"]["order"],
            "not a clean failover",
        )
        check(
            s["host"] == "b" and s["epoch"] == 2 and d["external"]["initial"]["host"] == "b", "no replacement"
        )
        check(
            [x["status"] for x in delivered] == [0, 0, 200, 200, 409, 409]
            and [x["node"] for x in rows(ev, "launch")] == ["a", "b", "b"],
            "wrong delivery sequence",
        )
        check(
            only(ev, "inject")["when"] == "committed"
            and any(
                x["signal"] == "SIGKILL" and x["broker"] == only(ev, "committed")["broker"]
                for x in rows(ev, "broker-exit")
            ),
            "post-commit broker was not stopped",
        )
        check(
            ev.index(held)
            < ev.index(rows(ev, "transport-exit")[0])
            < ev.index(rows(ev, "owner")[1])
            < ev.index(rows(ev, "vm-running")[0])
            < ev.index(only(ev, "committed"))
            < ev.index(only(ev, "inject")),
            "premature recovery or missing gap",
        )
    elif when in ("committed", "ack"):
        check(
            s == b["state"] and d["ledger"]["rev"] == b["rev"] and s["epoch"] == 1,
            "terminal effect was rewritten",
        )
        if when == "ack":
            check(
                d["ack"]["initial"]["host"] == "b"
                and d["external"]["initial"]["status"] == 201
                and ev.index(delivered[0]) < ev.index(held),
                "ack before loss",
            )
            http(d["ack"], s, ev, True)
        else:
            check(
                [e["status"] for e in delivered] == [0, 200, 200, 409, 409] and delivered[1]["host"] == "b",
                "missing response gap",
            )
    else:
        check(
            when == "source" and [e["status"] for e in delivered] == [0, 422, 422, 409, 409],
            "no explicit refusal",
        )
    if when != "ack":
        check(
            delivered[0]["host"] == "a" and rows(ev, "transport-exit")[0]["code"] != 0,
            "no observed host disconnection",
        )
    return (
        next(x["at"] for x in delivered if x["host"] == "b" and x["status"] in (200, 201, 422)) - held["at"]
    )


def verify_run(d):
    s = verify_common(d)
    kind = d["plan"]["type"]
    ev = d["events"]
    if kind == "host":
        return host(d, s)
    if kind == "fault":
        return fault(d, s)
    if kind == "drill":
        drill(d, s)
    elif kind == "fence":
        fence(d, s)
    elif kind == "example":
        mode = d["plan"]["mode"]
        expected = mode if mode in ("ambiguous", "impossible", "drift") else "accepted"
        check(s["result"] == expected, "unexpected example decision")
        if mode == "slow":
            first = only(ev, "held")
            end = only(ev, "released")
            check(
                end["vm"] == first["vm"]
                and end["at"] - first["at"] >= 52000
                and end["at"]
                <= one(
                    (x for x in rows(ev, "branch-ready") if x["vm"]["id"] == first["vm"]), "delayed snapshot"
                )["at"],
                "delay did not precede inspection",
            )
        if mode == "migration-replay":
            check(
                only(ev, "interrupted")["id"] == only(ev, "replayed")["old"]["id"], "migration replay missing"
            )
        if mode == "drift":
            check(
                only(ev, "requote")["cents"] == 7607
                and s["epoch"] == 2
                and any(x["signal"] == "SIGKILL" for x in rows(ev, "broker-exit")),
                "price race not observed",
            )
    else:
        raise ValueError("unknown experiment")


def drill(d, s):
    ev = d["events"]
    wanted = [
        "controller:source",
        "broker:safe",
        "branch:branch-ready",
        "controller:partial",
        "controller:chosen",
        "winner:checked",
        "controller:precommit",
        "controller:committed",
        "broker:before-reply",
    ]
    cuts = rows(ev, "inject")
    check(
        d["plan"]["targets"] == wanted == [i["victim"] + ":" + i["when"] for i in cuts],
        "wrong drill schedule",
    )
    check(
        len({x["pid"] for x in cuts if x["victim"] == "controller"}) == 5,
        "five distinct controller exits needed",
    )
    check(
        sum(x.get("signal") == "SIGKILL" for x in rows(ev, "controller-exit")) == 5,
        "five controllers not observed",
    )
    check(sum(x.get("signal") == "SIGKILL" for x in rows(ev, "broker-exit")) == 2, "two brokers not observed")
    for i in cuts:
        at = ev.index(i)
        if i["when"] == "before-reply":
            point = one(
                (
                    p
                    for p in rows(ev[:at], "before-reply")
                    if p["seq"] == i["seq"]
                    and p["broker"] == i["pid"]
                    and p["rev"] == d["ledger"]["rev"]
                    and p["status"] == 200
                ),
                "wrong response broker or revision",
            )
            check(point["broker"] == only(ev, "committed")["broker"], "changed broker before response")
        else:
            point = one(
                (
                    p
                    for p in ev[:at]
                    if p.get("seq") == i["seq"] and p["event"] == i["when"] and p.get("epoch") == i["epoch"]
                ),
                "missing drill point",
            )
        if i["victim"] in ("controller", "broker"):
            who = "pid" if i["victim"] == "controller" else "broker"
            check(
                any(
                    r[who] == i["pid"] and r["signal"] == "SIGKILL"
                    for r in rows(ev[at:], i["victim"] + "-exit")
                ),
                "drill exit not observed",
            )
        else:
            check(
                any(
                    r["id"] == i["vm"] == point["vm"]["id"]
                    and r["from"] == "running"
                    and r["to"] == "stopped"
                    for r in rows(ev[at:], "interrupted")
                ),
                "drill VM still live",
            )
    check(
        s["epoch"] == 2
        and len(rows(ev, "restart")) == 2
        and len(rows(ev, "replayed")) == 1
        and len(rows(ev, "branch-lost")) >= 1,
        "drill recovery",
    )
    check([e["status"] for e in rows(ev, "http")] == [0, 0, 200, 200, 409, 409], "drill client retry")
    compare_disk(s, d["control"])


def removal(d):
    r, b = d["removal"], d["barrier"]
    s = b["state"]
    name = d["job"]["run"]
    check(
        r["absent"] is True
        and r["run"] == name
        and r["when"] == b["when"]
        and r["beforeRevision"] == b["rev"]
        and len(r["priorTransfer"]) == 64,
        "operator evidence",
    )
    # Wall clocks of operator and witness are different instruments. Use
    # the witness clock for latencies. Require a consistent coarse ordering.
    check(r["requested"] <= r["verified"] and r["requested"] >= b["at"] - 2000, "host removal timeline")
    vm = only(d["events"], "source")["vm"]
    early = b["when"] == "source"
    line = one((x for x in r["originalObjects"] if x[0] == vm["id"]), "source inventory")
    check(
        line[1] == name + "-1-origin"
        and line[3] == ("running" if early else "paused")
        and line[-1] == "worker-a",
        "origin state",
    )
    if not early:
        check(
            any(
                x[0] == s["point"]["id"] and x[2] == vm["id"] and x[-1] == "yes" for x in r["originalObjects"]
            ),
            "Point missing before destruction",
        )
    if b["when"] == "safe":
        check(rows(d["events"], "vm-running")[0]["at"] >= r["verified"] - 2000, "arm opened before deletion")


def gate():
    entries = [
        json.loads(l, object_pairs_hook=unique_keys)
        for l in (PROOF / "gate" / "point.jsonl").read_text().splitlines()
    ]
    check(
        [x["kind"] for x in entries]
        == ["start", "source", "captured", "pinned", "stopped", "resume", "sale", "closed"],
        "gate trace",
    )
    start, a, point, pin, stopped, b, sale, closed = [x["data"] for x in entries]
    check(start == closed == EMPTY, "gate cleanup")
    check(
        point["of"] == pin["of"] == a["vm"]["id"] == stopped["id"] and stopped["to"] == "stopped",
        "gate source",
    )
    check(
        a["vm"]["on"] == "worker-a"
        and b["vm"]["on"] == "worker-b"
        and pin["ready"]
        and "worker-b" in pin["pinned"]["on"]
        and b["vm"]["from"] == pin["id"] == point["id"],
        "gate placement",
    )
    check(a["cut"] == b["before"], "gate cut")
    who = source(a["cut"], True)
    check(
        sale["buyer"]["cents"] == 7606
        and sale["rival"]["status"] == "sold-out"
        and sale["ledger"]["ranked"] == 20000
        and sale["ledger"]["wrong"] == 0
        and sale["ledger"]["writer"] == who["worker"]["xid"],
        "gate SQL",
    )


def verify_sources(sources):
    check(
        "continuum/src/engine.mjs" in sources and "continuum/src/reservation.sh" in sources,
        "no source fingerprint",
    )
    for key, digest in sources.items():
        path = Path(key)
        check(not path.is_absolute() and ".." not in path.parts, "unsafe input")
        base = ROOT.parent if "/" in key else ROOT.parent / "resurrection"
        actual = base / path
        if sha(actual.read_bytes()) != digest:
            archived = PROOF / "runtime" / (path.stem + "-" + digest[:16] + path.suffix + ".txt")
            check(sha(archived.read_bytes()) == digest, "runtime changed: " + key)


def fleet_map():
    fleets = {}
    fingerprints = set()
    for p in sorted((PROOF / "fleets").glob("*.json")):
        data = read(p)
        check(data["inventory"] == INVENTORY and data["runs"], "missing final inventory")
        check(data["runs"] == sorted(set(data["runs"])), "invalid fleet members")
        roles = sorted(data["members"])
        check(roles in (list("abc"), ["c"]), "unknown layout")
        for i, role in enumerate(roles):
            m = data["members"][role]
            ident_hash = m["fingerprint"]
            check(re.fullmatch("[a-f0-9]{64}", ident_hash) and ident_hash not in fingerprints, "reused host")
            fingerprints.add(ident_hash)
            check(
                m["absentBefore"]
                and m["private"]
                and m["sshDisabled"]
                and m["vcpu"] == 8
                and 0 < m["ttlMinutes"] <= 180
                and m["last"] == "running"
                and m["removal"] == "destroyed"
                and m["usage"] == "deleted"
                and m["remainingRoles"] == roles[i + 1 :],
                "host status",
            )
        verify_sources(data["sources"])
        for name in data["runs"]:
            check(name not in fleets, "run counted twice")
            fleets[name] = (p.stem, roles)
    return fleets, len(fingerprints)


def expected():
    return (
        {f"xq20261226n{n:03}" for n in range(100)}
        | {f"xloss{n:02}" for n in range(10, 20)}
        | {
            "xearly",
            "xpost",
            "xack",
            "xfence1",
            "xfence2",
            "xmigrate",
            "xmigrate2",
            "xambiguous",
            "ximpossible",
            "xdrift",
            "xslow",
            "xdrill11",
        }
    )


def stats(values):
    values = sorted(values)
    return {
        "n": len(values),
        "medianMs": median(values),
        "p95Ms": values[math.ceil(0.95 * len(values)) - 1],
        "minMs": values[0],
        "maxMs": values[-1],
    }


def verify_all():
    gate()
    mapping, total = fleet_map()
    check(
        set(mapping) == expected() == {x.stem for x in (PROOF / "records").glob("*.json")},
        "campaign incomplete",
    )
    results = {}
    targets = Counter()
    host_ms = []
    fault_ms = []
    transports = []
    phases = {}
    cases = set()
    cp = set()
    for name in sorted(mapping):
        try:
            data = read(PROOF / "records" / (name + ".json"))
            if "sources" in data:
                verify_sources(data["sources"])
            job = data["job"]
            kind = data["plan"]["type"]
            group, roles = mapping[name]
            check(data["fleet"] == group and name == job["run"], "file identity")
            check(roles == (["c"] if kind == "fault" else list("abc")), "wrong fleet size")
            check(job["key"] == "xr9-" + sha(("xorath10/" + name).encode())[:36], "request key")
            s = data["ledger"]["state"]
            if "point" in s:
                check(s["point"]["id"] not in cp, "reused Point across experiments")
                cp.add(s["point"]["id"])
            elapsed = verify_run(data)
            results[name] = dict(result=s["result"], orders=len(s["order"]), kind=kind, epoch=s["epoch"])
            if kind == "fault":
                plan = data["plan"]
                check(name == f"xq20261226n{plan['index']:03}", "fault index")
                targets[plan["victim"]] += 1
                phases.setdefault(plan["victim"], set()).add((plan["when"], plan["op"]))
                fault_ms.append(elapsed)
            elif kind == "host":
                removal(data)
                when = data["plan"]["when"]
                if when == "safe":
                    check(name.startswith("xloss") and group not in cases, "not an independent host")
                    cases.add(group)
                    host_ms.append(elapsed)
                    events = data["events"]
                    transports.append(
                        next(x["at"] for x in rows(events, "http") if x["status"] == 200)
                        - rows(events, "transport-exit")[0]["at"]
                    )
                else:
                    check(
                        name == {"source": "xearly", "committed": "xpost", "ack": "xack"}[when],
                        "wrong boundary",
                    )
            elif kind == "example":
                check(
                    data["plan"]["mode"]
                    == {
                        "xmigrate": "migration",
                        "xmigrate2": "migration-replay",
                        "xambiguous": "ambiguous",
                        "ximpossible": "impossible",
                        "xdrift": "drift",
                        "xslow": "slow",
                    }[name],
                    "wrong example",
                )
            elif kind == "fence":
                check(
                    data["fence"]["window"] == {"xfence1": "before", "xfence2": "after"}[name],
                    "fence coverage",
                )
            else:
                check(kind == "drill" and name == "xdrill11", "unknown trial")
        except (ValueError, KeyError, IndexError, TypeError, StopIteration) as e:
            raise ValueError(f"{name}: {e}") from e
    check(targets == dict(broker=25, controller=25, branch=25, winner=25), "unbalanced campaign")
    check(
        {k: len(v) for k, v in phases.items()} == dict(controller=14, broker=15, branch=2, winner=4),
        "fault window coverage",
    )
    check(len(cases) == 10, "expected ten distinct host losses")
    check(
        Counter(x["result"] for x in results.values())
        == dict(accepted=118, ambiguous=1, impossible=1, drift=1, **{"source-unavailable": 1}),
        "result totals",
    )
    return dict(
        trials=len(results),
        hosts=total,
        targets=dict(targets),
        hostHoldToReply=stats(host_ms),
        hostDisconnectToReply=stats(transports),
        faultToReply=stats(fault_ms),
        results=results,
    )


def manifest():
    data = read(PROOF / "manifest.json")
    check(data["format"] == 1 and data["algorithm"] == "sha256", "unknown inventory format")
    paths = {
        p.relative_to(PROOF).as_posix()
        for p in PROOF.rglob("*")
        if p.is_file() and p != PROOF / "manifest.json"
    }
    check(paths == set(data["files"]), "file inventory differs")
    for name, digest in data["files"].items():
        p = PROOF / name
        check(not p.is_symlink() and sha(p.read_bytes()) == digest, "digest mismatch: " + name)


def inspect_run(run):
    d = read(PROOF / "records" / (run + ".json"))
    s = d["ledger"]["state"]
    events = d["events"]
    print(f"XØRATH 10   {run}   |   {s['result']}   |   revision {d['ledger']['rev']}")
    print("Witness time relative to the first recorded event")
    watch = {
        "launch",
        "listening",
        "controller-exit",
        "broker-exit",
        "before-reply",
        "owner",
        "hold-for-removal",
        "source",
        "captured",
        "safe",
        "transport-exit",
        "inject",
        "interrupted",
        "branch-lost",
        "reconciled",
        "winner-lost",
        "replayed",
        "chosen",
        "checked",
        "committed",
        "refused",
        "http",
        "old-write-rejected",
        "paused",
        "resumed",
        "consensus-read",
        "held",
        "released",
        "ack-preserved",
        "complete",
        "requote",
    }
    for e in events:
        if e["event"] not in watch:
            continue
        if e["event"] in ("controller-exit", "broker-exit") and not e.get("signal"):
            continue
        labels = [
            "node",
            "host",
            "epoch",
            "rev",
            "status",
            "victim",
            "when",
            "code",
            "signal",
            "ms",
            "result",
        ]
        info = "  ".join(f"{k}={e[k]}" for k in labels if e.get(k) is not None)
        print(f"  +{(e['at'] - events[0]['at']) / 1000:7.3f}s   {e['event']:20s} {info}")
    if "point" in s:
        print(f"\n{d['job']['source']}  ->  {s['point']['id']}  ->  {d['job']['destination']}")
        if d["job"]["recipe"] == "checkout":
            worker = next(x for x in s["cut"]["db"]["sessions"] if x["name"] == "worker")
            print(f"6 sessions and 6 Unix sockets. Original ranking transaction {worker['xid']}.")
            print("  slot    feeds A/B/coupon     sale USD    ranked    incorrect")
            for r, a in zip(s["completed"], d["job"]["actions"]):
                l = r["observation"]["ledger"]
                bits = " / ".join("1" if a & (1 << i) else "0" for i in range(3))
                print(
                    f"  {r['slot']:>4}    {bits:^16}    {l['price'] / 100:>7.2f}    {l['ranked']:>6}    {l['wrong']:>9}"
                )
        else:
            for r, a in zip(s["completed"], d["job"]["actions"]):
                x = r["observation"]["audit"]
                print(f"  {a:10s}    {x['mismatches']:>5} of {x['rows']} amounts changed")
        print(f"Selection is {s['choice']['reason']}. Picked slot is {s['choice']['pick']}.")
        if "control" in d:
            x = d["control"]["actual"]
            print(
                f"Disk-only twin booted. {x['sessions']} original sessions, {x['locks']} waiting locks, {x['ranked']} ranking rows."
            )
    print(f"Order count {len(s['order'])}. Remaining resources {d['closed']}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true")
    parser.add_argument(
        "--run", choices=sorted(expected()), help="show one result after verifying the entire suite"
    )
    args = parser.parse_args()
    manifest()
    report = verify_all()
    if args.json:
        print(json.dumps(report, indent=2))
    elif args.run:
        inspect_run(args.run)
    else:
        print("CONTINUUM  |  Independent Python audit  |  offline")
        print(
            "U1   9 interruptions on one request, 1 order. Four explicit refusals across separate requests."
        )
        print("U2   10/10 distinct source deletions, plus pre-cut, post-commit and post-ACK controls.")
        print("U3   10/10 pairs. Live: 6 sessions, original writer, 20,000 correct rows. Disk: 0, 0, 0.")
        print("U4   100/100 one accepted order per trial, 25 interruptions per target.")
        print("U5   Two PostgreSQL recipes. One exact migration, then recovery with a new winner.")
        print("U6   Original broker fenced before and after the replacement committed.")
        for k in ("hostHoldToReply", "hostDisconnectToReply", "faultToReply"):
            s = report[k]
            print(f"     {k} (n={s['n']}) median {s['medianMs'] / 1000:.3f}s, p95 {s['p95Ms'] / 1000:.3f}s.")
        print(
            f"PASS {report['trials']} measured trials. {report['hosts']} distinct lab machines removed. No live cloud calls."
        )


if __name__ == "__main__":
    main()
