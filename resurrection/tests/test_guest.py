import json
import os
import sys
from pathlib import Path
import tempfile
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import vmfork as guest
from workload import ledger, payment


class Publication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        os.environ.update(XR_BIND="127.0.0.1", XR_GUEST_PORT="0")
        db = ledger("payments.db", [["café", "id", 120]])
        db.commit()
        db.close()
        guest.state = dict(phase="proposed", machine="winner", nonce="fresh", receipt="proof")
        guest.policy = 7
        guest.application = ("/pay", payment)
        self.cmd = dict(op="publish", machine="winner", receipt="proof", nonce="fresh", epoch=1)
        guest.dispatch(self.cmd)
        self.addCleanup(guest.listener.server_close)
        self.addCleanup(guest.listener.shutdown)

    def test_duplicate_conflict_and_stale(self):
        original = guest.listener
        for epoch in [1, 2, 2]:
            self.assertEqual(guest.dispatch(dict(self.cmd, epoch=epoch))["binds"], 1)
            self.assertIs(guest.listener, original)
        for change in [dict(epoch=1), dict(epoch=3, receipt="other"),
                       dict(epoch=3, machine="other"), dict(epoch=3, nonce="other")]:
            with self.assertRaises(ValueError):
                guest.dispatch(dict(self.cmd, **change))
        self.assertEqual(guest.state["epoch"], 2)

    def test_real_http(self):
        def post(path, body):
            url = "http://127.0.0.1:%d%s" % (guest.listener.server_port, path)
            try:
                reply = urllib.request.urlopen(url, json.dumps(body).encode(), timeout=3)
            except urllib.error.HTTPError as err:
                reply = err
            with reply:
                return reply.code, json.load(reply)
        self.assertEqual(post("/control", self.cmd)[0], 405)
        self.assertEqual(post("/pay", ["a", "x", 219])[0], 405)
        with self.assertRaises(ValueError):
            guest.dispatch(dict(self.cmd, op="admit", nonce="wrong"))
        for _ in range(2):
            guest.dispatch(dict(self.cmd, op="admit"))
        self.assertEqual(post("/pay", ["a", "x", True])[0], 400)
        codes, hashes = [], set()
        for amount in [219, 219, 220]:
            code, result = post("/pay", ["café", "new", amount])
            codes.append(code)
            hashes.add(result["digest"])
            self.assertEqual(result["rows"], 2)
            self.assertEqual(result["writes"], int(code == 201))
        self.assertEqual(codes, [201, 200, 409])
        self.assertEqual(len(hashes), 1)
        self.assertEqual(post("/pay", ["bravo", "new", 219])[0], 201)
