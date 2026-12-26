from contextlib import closing
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from workload import collect, dealer, digest, ledger, replay, rows, settle

PREFIX = [["café", "ref-" + str(i), i + 100] for i in range(64)]
JOB = dict(prefix=PREFIX, plans=list(range(8)))


class Cut(unittest.TestCase):
    def test_disk_and_full_transcript(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "job.json").write_text(json.dumps(JOB))
            pid, client, fingerprint = dealer()
            (root / "quote.sha256").write_text(fingerprint)
            db = ledger(root / "payments.db", PREFIX)
            self.assertTrue(db.in_transaction)
            self.assertEqual(len(rows(db)), 64)
            quote = collect(pid, client, fingerprint)
            db.close()  # Local rollback control. The live run actually boots a copy of the Point disk.
            def command(op, stdin=None):
                return json.loads(subprocess.check_output(
                    [sys.executable, "-B", str(ROOT / "workload.py"), op],
                    cwd=d, input=json.dumps(stdin).encode()))
            cold = command("restart")
            full = command("replay", quote)
            self.assertEqual(cold["committed"], 0)
            self.assertEqual(cold["commitment"], digest(quote))
            self.assertEqual(full["digests"], replay(JOB, quote))
            self.assertEqual(len(set(cold["digests"]) & set(full["digests"])), 0)

    def test_aggregate_trap(self):
        def run(i):
            with closing(ledger(":memory:", PREFIX)) as db:
                return settle(db, PREFIX, [12000, 54], i)
        wrong, right = run(5), run(7)
        self.assertEqual(len(right["rows"]), 66)
        self.assertEqual(wrong["rows"], right["rows"])
        self.assertEqual(wrong["trace"][1]["status"], 200)
        self.assertEqual(right["trace"][1]["status"], 409)
        self.assertEqual(right, run(8))


if __name__ == "__main__":
    unittest.main()
