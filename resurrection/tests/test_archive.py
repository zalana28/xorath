import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from verify import audit
from workload import replay


class Evidence(unittest.TestCase):
    def test_replay_both_controls_in_real_sqlite(self):
        folders = sorted(p for p in (ROOT / "evidence").iterdir() if p.is_dir())
        self.assertEqual([p.name for p in folders], ["blackout", "chaos", "eight", "none"])
        for folder in folders:
            def read(name):
                return json.loads((folder / (name+".json")).read_bytes())
            raw = read("cohort")
            job = read("intent")["job"]
            cold = raw["restart"]
            self.assertEqual(replay(job, cold["replacement"]), cold["digests"])
            if (folder / "transcript.json").exists():
                quote = next(b["reply"]["result"]["quote"] for b in raw["branches"] if "reply" in b)
                self.assertEqual(replay(job, quote), read("transcript")["digests"])

    def test_proof_rejects_tampering_without_using_manifest(self):
        for run, filename, path, change in [
            ("eight", "independent-request", ["result","conflict","status"], 200),
            ("eight", "independent-request", ["result","retry","writes"], 1),
            ("eight", "independent-request", ["result","port","id"], "prt_new"),
            ("blackout", "watchdog", ["ingress"], 200),
            ("chaos", "journal", ["state","decision","eligible"], [1]),
            ("none", "journal", ["state","phase"], "serving"),
            ("eight", "closed", ["state","counts","disk"], 1),
            ("eight", "transcript", ["digests",0], "other")
        ]:
            with self.subTest(run=run, field=path), tempfile.TemporaryDirectory() as base:
                root = Path(base) / run
                shutil.copytree(ROOT / "evidence" / run, root)
                audit(root)
                file = root / (filename+".json")
                data = json.loads(file.read_bytes())
                node = data
                for key in path[:-1]:
                    node = node[key]
                node[path[-1]] = change
                file.write_text(json.dumps(data))
                with self.assertRaises(AssertionError):
                    audit(root)
