"""Run bounded groups on a disposable single-worker host. Stop at the first failure."""

import pathlib, time, sys, tarfile, hashlib, json
from fleet import P, read, check, remote, fetch, require
from loss import inside


def name(i, seed):
    return f"xq{seed}n{i:03d}"


def harvest(lo, hi, seed):
    runs = [name(i, seed) for i in range(lo, hi)]
    base = P / "copied"
    base.mkdir(exist_ok=True)
    path = f"/tmp/xorath/chunk-{seed}-{lo}.tgz"
    cmd = (
        f"""cd /tmp/xorath; ./inner 'cd lab/xr/runs; tar czf - {" ".join(runs)}' >{path}; sha256sum {path}"""
    )
    digest = remote("c", cmd).decode().split()[0]
    target = base / pathlib.Path(path).name
    fetch("c", path, target)
    require(hashlib.sha256(target.read_bytes()).hexdigest() == digest, "transfer mismatch")
    with tarfile.open(target, "r:gz") as z:
        for f in z:
            if f.isdir():
                continue
            r, what = f.name.split("/")
            require(
                f.isfile()
                and r in runs
                and what in ("plan.json", "ledger.json", "external.json", "events.jsonl", "closed.json"),
                "not a receipt",
            )
            d = base / r / "final"
            d.mkdir(parents=True, exist_ok=True)
            (d / what).write_bytes(z.extractfile(f).read())
            (d / "transfer.sha256").write_text(digest + "\n")
    for r in runs:
        d = base / r / "final"
        s = read(d / "ledger.json")["state"]
        require(
            s["request"] == r and s["phase"] == "done" and len(s["order"]) == 1 and s["units"] == 0,
            "incomplete trial",
        )
        require(
            read(d / "closed.json") == dict(machine=0, point=0, disk=0, network=0, port=0), "objects remain"
        )
        events = [json.loads(l) for l in (d / "events.jsonl").read_text().splitlines()]
        require(
            sum(i["event"] == "inject" for i in events) == 1 and events[-1]["event"] == "complete",
            "missing fault",
        )
    print(lo, hi, "saved", digest[:16], flush=True)


def batch(lo, hi, chunk=4, seed=20261226):
    require(0 <= lo < hi <= 100 and 1 <= chunk <= 6 and 0 < seed < 100000000, "invalid bounds")
    check("c")
    import re

    cache = inside("c", "cd xr; node continuum/src/cache.mjs prepare").decode().strip()
    require(re.fullmatch(r"dsk_[a-z0-9]+", cache), "unrecognized input disk")
    for i in range(lo, hi, chunk):
        check("c")
        end = min(i + chunk, hi)
        remaining = read(P / "c" / "born.json") + 60 * read(P / "plan.json")["minutes"] - time.time()
        require(remaining > max(220, (end - i) * 110 + 75), "collect and close or extend the timer first")
        print(i, end, "remaining seconds", int(remaining), flush=True)
        cmd = f"cd xr; export XR_ETCD_PORT=12379 XR_CACHED_IMAGE={cache}; node continuum/src/faults.mjs {i} {end} {seed} >group-{i}.log 2>&1"
        inside("c", cmd, 900)
        harvest(i, end, seed)


if __name__ == "__main__":
    batch(*map(int, sys.argv[1:]))
