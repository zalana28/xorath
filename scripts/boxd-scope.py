"""Check read scope of two ephemeral machine tokens on owned test machines."""
import argparse
import hashlib
import json
import os
import subprocess
from datetime import datetime, timezone

def cli(*args, token=None):
    env = os.environ.copy()
    if token:
        env["BOXD_TOKEN"] = token
    return subprocess.run(["boxd", "machine", *args, "--region", region, "--json"],
                          capture_output=True, text=True, env=env, timeout=30)

def read(machine, token=None):
    req = cli("get", machine, token=token)
    if req.returncode:
        msg = (req.stdout + req.stderr).lower()
        for reason in ("no machine", "forbidden", "permission denied", "not authorized", "outside", "not found", "not in scope"):
            if reason in msg:
                return {"exit": req.returncode, "reason": reason}
        raise SystemExit("Unexpected read failure. Check CLI connectivity and scope.")
    details = json.loads(req.stdout)
    if details["status"] != "running":
        raise SystemExit("Both fixtures must be running")
    return details

def stamp():
    return datetime.now(timezone.utc).isoformat()

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("machines", nargs=2)
parser.add_argument("--region", required=True)
args = parser.parse_args()
region = args.region
fixtures = [read(item) for item in args.machines]
if fixtures[0]["id"] == fixtures[1]["id"]:
    raise SystemExit("Two distinct machines required")
report = {"start": stamp(), "region": region, "users": 1, "ttl_seconds": 120, "tests": []}
for i, item in enumerate(fixtures):
    other = fixtures[1-i]
    key = cli("token", item["id"], "--expires-in", "120")
    if key.returncode:
        raise SystemExit("Could not mint scoped token")
    token = json.loads(key.stdout)["token"]
    if not token:
        raise SystemExit("Empty token")
    row = {"fixture_sha256": hashlib.sha256(item["id"].encode()).hexdigest()}
    for step in ["owner_before", "foreign_id", "foreign_name", "owner_after"]:
        if step.startswith("owner"):
            response = read(item["id"], token)
            if response.get("id") != item["id"]:
                raise SystemExit("Positive control failed")
            row[step] = response["status"]
        else:
            response = read(other[step.split("_")[1]], token)
            if "reason" not in response:
                raise SystemExit("Unexpected visibility across scopes")
            row[step] = response
    report["tests"].append(row)
report["finish"] = stamp()
print(json.dumps(report, indent=2))
