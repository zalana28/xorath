"""Exercise two independent rejection paths on throwaway copies of a release."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parents[1]


def refused(command, expected):
    result = subprocess.run(command, cwd=root, text=True, capture_output=True)
    if result.returncode == 0 or expected not in result.stderr:
        raise RuntimeError(f"Unexpected outcome: {result.stderr[-300:]}")


with TemporaryDirectory() as d:
    evidence = Path(d) / "evidence"
    shutil.copytree(root / "evidence", evidence)
    qa = evidence / "qa"
    table = qa / "runs-verified.csv"
    original = table.read_text()
    table.write_text(original.replace("warmup-G1", "changed", 1))
    audit = [sys.executable, "scripts/audit.py", "--root", str(evidence)]
    if (qa / "SHA256SUMS").is_file():
        refused(audit, "File changed: runs-verified.csv")
        print("PASS changed trial rejected by file manifest")
        # Exercise the CSV validator separately on the same modified copy.
        (qa / "SHA256SUMS").unlink()
    refused(audit, "Trial differs from recorded JSON")
    print("PASS changed trial rejected by independent CSV comparison")
    proof = qa / "virtax-random.json"
    payload = json.loads(proof.read_text())
    payload["record"]["result"]["answers"]["delta"] += 1
    proof.write_text(json.dumps(payload))
    refused(
        ["node", "--import", "tsx", "scripts/verify.ts", str(proof)], "Changed evidence"
    )
    print("PASS changed answer rejected by TypeScript verifier")

    for source, field in [
        ("batch-cold-1.json", "cleanupMs"),
        ("batch-pooled-1.json", "totalMs"),
    ]:
        batch = evidence / "e2e" / source
        payload = json.loads(batch.read_text())
        payload["record"]["result"][field] += 1000
        batch.write_text(json.dumps(payload))
        refused(
            ["node", "--import", "tsx", "scripts/verify.ts", str(batch)],
            "Changed evidence",
        )
    print("PASS modified cold and pooled clocks rejected")
