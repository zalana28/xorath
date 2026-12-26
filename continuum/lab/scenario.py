"""Small, named scenarios on a disposable three-member Continuum lab."""

import re
import sys
import time

from collect import collect
from fleet import P, check, read, require
from loss import inside

MODES = ("checkout", "migration", "migration-replay", "slow", "ambiguous", "impossible", "drift", "drill")
EMPTY = dict(machine=0, point=0, disk=0, network=0, port=0)


def scenario(run, kind):
    require(re.fullmatch("x[a-z0-9]{3,18}", run), "unsafe name")
    require(kind in MODES + ("before", "after"), "unknown scenario")
    plan = read(P / "plan.json")
    require(
        plan["roles"] == list("abc") and not (P / "copied" / run).exists(),
        "fresh run on three members required",
    )
    for role in plan["roles"]:
        require(check(role)["status"] == "running", "unavailable host")
        left = read(P / role / "born.json") + 60 * plan["minutes"] - time.time()
        require(left > 360, "not enough time for a new experiment")
    fence = kind in ("before", "after")
    module = "fencing" if fence else "examples"
    options = kind
    if kind == "drill":
        module = "drill"
        options = (
            "a controller:source broker:safe branch:branch-ready controller:partial "
            "controller:chosen winner:checked controller:precommit controller:committed broker:before-reply"
        )
    if fence:
        # Freeze only the disposable local member while its own broker remains live.
        inside(
            "a",
            'test "$(cat role)" = a; test "$(systemctl show -p FreezerState --value xr-journal)" = running; ./journal/etcdctl endpoint health',
        )
    try:
        inside("c", f"cd xr; node continuum/src/{module}.mjs {run} {options} >{run}.log 2>&1")
    finally:
        try:
            if fence:
                inside(
                    "a",
                    """test "$(cat role)" = a; test "$(hostname)" = xr-a
test "$(systemctl show -p User --value xr-journal)" = ubuntu
systemctl show -p ExecStart --value xr-journal |grep -q /home/ubuntu/lab/journal/journal
if test "$(systemctl show -p FreezerState --value xr-journal)" = frozen;then sudo -n systemctl thaw xr-journal; fi
test "$(systemctl show -p FreezerState --value xr-journal)" = running
./journal/etcdctl endpoint health""",
                )
        finally:
            path = collect(run)
    require(read(path / "closed.json") == EMPTY, "unfinished cleanup")
    s = read(path / "ledger.json")["state"]
    require(s["request"] == run and s["phase"] == "done", "incomplete decision")
    print(run, kind, s["result"], "saved", flush=True)


if __name__ == "__main__":
    scenario(*sys.argv[1:])
