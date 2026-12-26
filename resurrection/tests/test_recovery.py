"""New receipts must stand on their own without relying on manifest validation."""
import json
from pathlib import Path
from shutil import copytree
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from verify_drills import ROOT, read, verify_trial, locked
from model import explore


class Drills(unittest.TestCase):
    def test_enumerate_two_machine_states(self):
        self.assertEqual(explore(),dict(states=118,transitions=373,actions=12))

    def test_reject_false_claims(self):
        for name, path, value in [
            ("winter-0/journal",["state","retired",0,"phase"],"running"),
            ("winter-0/journal",["state","admission"],"some-other-machine"),
            ("winter-0/journal",["state","exported","rows",66,2],974),
            ("winter-0/point",["seed","point"],"pnt_not_the_same"),
            ("winter-0/independent-request",["result","conflict","writes"],1),
            ("winter/winter-5",["cut"],"prepared"),
            ("winter/winter-10",["target"],"etcd"),
            ("winter/winter-15",["signal"],"SIGTERM"),
            ("locked/refusal",["target"],"another-machine")
        ]:
            with self.subTest(file=name,field=path), tempfile.TemporaryDirectory() as d:
                root=Path(d)
                folder=next(part for part in name.split("/") if part.startswith("winter-") or part=="locked")
                copytree(ROOT/folder,root/folder)
                if folder!="locked": copytree(ROOT/"winter",root/"winter")
                data=root/(name+".json")
                obj=read(data)
                cursor=obj
                for part in path[:-1]: cursor=cursor[part]
                cursor[path[-1]]=value
                data.write_text(json.dumps(obj))
                with self.assertRaises(AssertionError):
                    if folder=="locked": locked(root)
                    else:
                        item=next(t for t in read(ROOT/"winter/plan.json") if t["name"]==folder)
                        verify_trial(root,item)
