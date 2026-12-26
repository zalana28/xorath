"""Run one host-loss trial on a dedicated fleet. Only A can be removed here."""

import sys, re, time
from concurrent.futures import ThreadPoolExecutor
from fleet import P, read, put, check, remove, require, remote
from collect import collect


def inside(n, cmd, timeout=900):
    from shlex import quote

    return remote(
        n,
        "cd /tmp/xorath; ./inner " + quote("set -e; cd lab; source ./env; export XR_ETCD_PORT=2379; " + cmd),
        timeout,
    )


def check_barrier(d, run, when):
    barrier = read(d / "barrier.json")
    job = read(d / "plan.json")["job"]
    s = barrier["state"]
    require(
        job["run"] == run == s["request"] and s["host"] == "a" and s["epoch"] == 1, "unexpected owner or key"
    )
    require(
        barrier["when"] == when
        and s["phase"] == {"safe": "safe", "committed": "done", "ack": "done", "source": "requested"}[when],
        "unexpected phase",
    )
    require(
        {(w["name"], w["health"]) for w in barrier["workers"]}
        == {("worker-a", "alive"), ("worker-b", "alive")},
        "unhealthy",
    )
    if when != "source":
        require(
            s["source"]["on"] == "worker-a" and s["frozen"]["to"] == "paused", "source was not frozen on A"
        )
        require(
            s["proof"]["ready"]
            and s["proof"]["id"] == s["point"]["id"]
            and s["proof"]["of"] == s["source"]["id"]
            and "worker-b" in s["proof"]["pinned"]["on"],
            "missing copy",
        )
        require(len(s["cut"]["db"]["sessions"]) == len(s["cut"]["sockets"]) == 6, "wrong source")
    require(len(s["order"]) == (when in ("committed", "ack")), "unexpected order count")
    require(s["units"] == 1 - len(s["order"]), "bad stock")
    return barrier


def destroy_source(run, when):
    wait = f"""cd xr; for i in {{1..420}};do
 if test -s runs/{run}/barrier.json;then exit 0;fi
 if test -f runs/{run}/events.jsonl && grep -q '"event":"failure"' runs/{run}/events.jsonl; then exit 2;fi
 sleep 1;done;exit 3"""
    inside("c", wait, 470)
    backup = collect(run, "before")
    barrier = check_barrier(backup, run, when)
    preproof = inside(
        "a", "./vx node list; ./vx machine list; ./vx point list; ./journal/etcdctl endpoint health"
    )
    (P / "a" / "last-inventory.log").write_bytes(preproof)
    source = barrier.get("origin") or barrier["state"]["source"]
    require(source["on"] == "worker-a" and source["role"] == "origin", "unexpected origin")
    line = [x.split() for x in preproof.decode().splitlines() if x.startswith(source["id"] + " ")]
    require(
        len(line) == 1
        and line[0][1] == run + "-1-origin"
        and line[0][-1] == "worker-a"
        and line[0][3] == ("running" if when == "source" else "paused"),
        "incorrect source placement",
    )
    if when == "ack":
        proof = read(backup / "external.json")
        require(
            proof["initial"]["status"] == 201
            and proof["initial"]["body"] == barrier["state"]["order"][0]
            and proof["retry"]["body"] == proof["initial"]["body"],
            "acknowledgement not observed",
        )
    for n in "abc":
        check(n)
    (P / "a" / "collected").write_text(run + " " + when + " " + str(barrier["rev"]))
    started = time.time_ns() // 1000000
    remove("a")
    put(
        P / "loss.json",
        dict(
            run=run,
            when=when,
            requested=started,
            verified=time.time_ns() // 1000000,
            absent=True,
            beforeRevision=barrier["rev"],
        ),
    )


def trial(run, seed, when="safe", fixture="unique"):
    require(
        re.fullmatch("x[a-z0-9]{3,18}", run)
        and when in ("safe", "committed", "source", "ack")
        and fixture in ("unique", "pair", "triple", "coupon"),
        "invalid host drill",
    )
    with ThreadPoolExecutor(2) as tasks:
        task = tasks.submit(
            inside,
            "c",
            f"cd xr; node continuum/src/loss.mjs {run} {int(seed)} {when} {fixture} >{run}.log 2>&1",
        )
        destroy_source(run, when)
        try:
            task.result()
        finally:
            result = collect(run)
        require(
            read(result / "closed.json") == dict(machine=0, point=0, disk=0, network=0, port=0),
            "remaining objects",
        )
        print(run, "verified capture and transfer", flush=True)


if __name__ == "__main__":
    trial(*sys.argv[1:])
