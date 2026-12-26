"""Confirm the evidence and all five inventories before deleting the remaining lab."""

from fleet import P, require, check, read, remove
from loss import inside
import sys


def finish(runs):
    roles = read(P / "plan.json")["roles"]
    require(runs and "c" in roles, "provide the run names")
    for name in runs:
        require(name.isalnum() and name.startswith("x"), "bad run id")
        path = P / "copied" / name / "final"
        if not (path / "closed.json").exists():
            path = path.parent / "repaired"
        require((path / "transfer.sha256").is_file(), "unverified transfer")
        require(
            read(path / "closed.json") == dict(machine=0, point=0, disk=0, network=0, port=0),
            "objects remain",
        )
        require(read(path / "ledger.json")["state"]["phase"] == "done", "unfinished")
    counts = inside("c", 'for k in machine disk network point port; do ./vx "$k" list;done').decode().strip()
    require(
        counts.splitlines()
        == ["No machines.", "No disks.", "No networks.", "No points.", "No public ports."],
        counts,
    )
    (P / "inventory.log").write_text(counts + "\n")
    remaining = [n for n in roles if not (P / n / "removed.json").exists()]
    for n in remaining:
        check(n)
    for n in remaining:
        (P / n / "collected").write_text(" ".join(runs))
        remove(n)


if __name__ == "__main__":
    finish(sys.argv[1:])
