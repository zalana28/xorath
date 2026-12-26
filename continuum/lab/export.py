"""Export a closed lab without credentials, environment files or unrelated inventory.

Usage: python3 -B continuum/lab/export.py FLEET OUTPUT_DIRECTORY [RUN ...]
The source must be the original operator directory. No cloud calls.
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import tarfile

FILES = {
    "plan.json",
    "ledger.json",
    "events.jsonl",
    "external.json",
    "closed.json",
    "survivors.json",
    "control.json",
    "barrier.json",
    "fence.json",
    "ack.json",
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(p):
    return json.loads(p.read_bytes())


def save(directory, name, data):
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / (name + ".json")
    # Compact records keep all 8 full SQL observations, with no deduplication.
    encoded = (json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()
    require(
        not re.search(
            rb"BEGIN [A-Z0-9 ]*PRIVATE KEY|Bearer |VIRTAX_API_KEY|/Users/[^/]+/|/home/[^/]+/\.ssh/|boxd\.sh/",
            encoded,
        ),
        "unsafe output",
    )
    if destination.exists():
        require(destination.read_bytes() == encoded, "refusing to replace a different record")
    else:
        with destination.open("xb") as f:
            f.write(encoded)


def confirm(path, tar_files):
    sha = (path / "transfer.sha256").read_text().strip()
    require(sha in tar_files, "source archive missing")
    with tarfile.open(tar_files[sha], "r:gz") as z:
        run = path.parent.name
        seen = set()
        for item in z:
            if not item.name.startswith(run + "/") or item.isdir():
                continue
            filename = item.name[len(run) + 1 :]
            require(item.isfile() and filename in FILES and filename not in seen, "unexpected file")
            require((path / filename).read_bytes() == z.extractfile(item).read(), "changed after transfer")
            seen.add(filename)
    require(seen == {p.name for p in path.glob("*.json*")}, "extra content")
    return sha


def clean(state):
    # This UUID is not a login credential. Publish only its fingerprint.
    if "token" in state:
        state["ownerFingerprint"] = digest(state.pop("token").encode())


def inspect_sources(fleet):
    # Hash the program actually sent to the lab, even if the checkout was
    # edited later. Exclude unused files and the operator's private keys.
    with tarfile.open(fleet / "app.tgz") as z:
        return {
            x.name: digest(z.extractfile(x).read())
            for x in z
            if x.isfile()
            and x.name.endswith((".mjs", ".json", ".sh"))
            and x.name not in ("continuum/src/partition.mjs", "checkout/src/xq.sh")
        }


def inventory(fleet):
    plan = load(fleet / "plan.json")
    roles = plan["roles"]
    require(roles in (["c"], list("abc")), "unknown layout")
    members = {}
    ids = {k: load(fleet / k / "machine.json")["id"] for k in roles}
    before = load(fleet / "before.json")
    for n in roles:
        r = fleet / n
        original = load(r / "machine.json")
        end = load(r / "final.json")
        removed = load(r / "removed.json")
        after = load(r / "after.json")
        usage = load(r / "usage.json")
        name = plan["name"] + "-" + n
        require(name == original["name"] == end["name"] == removed["name"] == usage["name"], "different lab")
        require(usage["vm_id"] == ids[n] == end["id"], "unexpected machine")
        require(not any(v["name"] == name for v in before + after), "identity existed or remains")
        require(
            end["networks"] == plan["name"] + "priv"
            and end["sharing"] == "private"
            and end["ssh_disabled"]
            and end["vcpu"] == 8
            and end["status"] == "running",
            "unexpected host",
        )
        members[n] = dict(
            fingerprint=digest(ids[n].encode()),
            private=end["sharing"] == "private",
            sshDisabled=end["ssh_disabled"],
            vcpu=end["vcpu"],
            ttlMinutes=plan["minutes"],
            last=end["status"],
            removal=removed["status"],
            usage=usage["status"],
            absentBefore=True,
            remainingRoles=sorted(
                k for k in roles if any(z["name"] == plan["name"] + "-" + k for z in after)
            ),
        )
    return dict(
        members=members,
        inventory=(fleet / "inventory.log").read_text().splitlines(),
        sources=inspect_sources(fleet),
    )


def export(fleet, out, runs):
    copied = fleet / "copied"
    files = {digest(p.read_bytes()): p for p in copied.glob("**/*.tgz")}
    summary = inventory(fleet)
    group = "fleet-" + digest(load(fleet / "plan.json")["name"].encode())[:16]
    records = {}
    for name in runs:
        require(re.fullmatch(r"x[a-z0-9]{3,18}", name) and name not in records, "invalid/duplicate run")
        t = copied / name / "final"
        sha = confirm(t, files)
        obj = load(t / "plan.json")
        require(obj["job"]["run"] == name, "wrong plan")
        obj.update(transfer=sha, fleet=group)
        for x in sorted(t.glob("*.json")):
            if x.name != "plan.json":
                obj[x.stem] = load(x)
        clean(obj["ledger"]["state"])
        obj["events"] = [json.loads(line) for line in (t / "events.jsonl").read_text().splitlines()]
        for event in obj["events"]:
            event.pop("stack", None)
        if "barrier" in obj:
            clean(obj["barrier"]["state"])
            before = t.parent / "before"
            captured = confirm(before, files)
            for key in ("barrier.json", "plan.json"):
                require((before / key).read_bytes() == (t / key).read_bytes(), "checkpoint changed")
            require(
                (t / "events.jsonl").read_bytes().startswith((before / "events.jsonl").read_bytes()),
                "checkpoint not a prefix",
            )
            boxd = load(fleet / "loss.json")
            require(boxd["run"] == name and boxd["absent"], "missing removal")
            inventory_log = (fleet / "a" / "last-inventory.log").read_text().splitlines()
            # Only Virtax's machine and Point lines. No management endpoints.
            obj["removal"] = {
                **boxd,
                "priorTransfer": captured,
                "originalObjects": [x.split() for x in inventory_log if x.startswith(("mch_", "pnt_"))],
            }
        # A re-deploy on the same private hosts may change the program
        # between two runs. Preserve the actual input for each such run.
        prior = fleet / "builds" / name
        if (prior / "app.tgz").is_file():
            obj["sources"] = inspect_sources(prior)
        records[name] = obj
    summary["runs"] = sorted(records)
    for name, obj in records.items():
        save(out / "records", name, obj)
    save(out / "fleets", group, summary)
    print(group, len(records), "checked and exported")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fleet", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("runs", nargs="+")
    args = parser.parse_args()
    export(args.fleet, args.output, args.runs)
