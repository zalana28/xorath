"""Try to falsify a passing run using single changes to real evidence in memory."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import audit


def record(run="xloss10"):
    return audit.read(audit.PROOF / "records" / (run + ".json"))


class EvidenceTests(unittest.TestCase):
    def corrupt(self, mutate, run="xloss10", check=audit.verify_run):
        data = record(run)
        check(data)
        mutate(data)
        with self.assertRaises(ValueError):
            check(data)

    def test_one_order_is_not_enough(self):
        def wrong(d):
            s = d["ledger"]["state"]
            s["order"][0]["cents"] += 1

        self.corrupt(wrong)
        self.corrupt(lambda d: d["ledger"]["state"]["order"].append(d["ledger"]["state"]["order"][0]))
        self.corrupt(lambda d: d["external"]["retry"]["body"].update(writer="other"))
        self.corrupt(lambda d: d["external"]["conflict"].update(status=200))
        self.corrupt(lambda d: d["ledger"]["state"]["receipt"]["conflict"].update(status="retry"))

    def test_false_lineage(self):
        self.corrupt(lambda d: d["ledger"]["state"]["proof"]["pinned"].update(on=["worker-a"]))
        self.corrupt(lambda d: d["ledger"]["state"]["completed"][6]["vm"].update(on="worker-a"))
        self.corrupt(lambda d: d["ledger"]["state"]["completed"][0]["vm"].update(diskOnly=True))
        self.corrupt(lambda d: d["ledger"]["state"]["completed"][3]["observation"]["before"]["sockets"].pop())
        self.corrupt(
            lambda d: d["ledger"]["state"]["completed"][1]["observation"]["before"]["db"]["sessions"][
                0
            ].update(pid=1)
        )

    def test_ranked_rows_and_cancelled_feeds(self):
        for patch in (dict(writer="1"), dict(writers=2), dict(ranked=19999), dict(wrong=1), dict(coupons=2)):
            with self.subTest(patch=patch):
                self.corrupt(
                    lambda d: d["ledger"]["state"]["completed"][2]["observation"]["ledger"].update(patch)
                )

    def test_no_cold_boot_shortcuts(self):
        self.corrupt(lambda d: d["control"]["actual"].update(ready=False))
        self.corrupt(lambda d: d["control"]["actual"].update(id="another-cluster"))
        self.corrupt(lambda d: d["control"].update(boot="unrelated"))
        self.corrupt(lambda d: d["control"]["log"].clear())
        self.corrupt(lambda d: d["control"]["actual"].update(ranked=1))

    def test_real_removal_and_teardown(self):
        self.corrupt(lambda d: d["closed"].update(network=1))
        self.corrupt(lambda d: d["survivors"].update(afterControl="alive"))
        self.corrupt(lambda d: d["removal"].update(absent=False), check=audit.removal)
        self.corrupt(lambda d: d["removal"].update(originalObjects=[]), check=audit.removal)
        self.corrupt(lambda d: d["removal"].update(beforeRevision="0"), check=audit.removal)
        self.corrupt(lambda d: d["ack"]["initial"]["body"].update(cents=9000), "xack")
        self.corrupt(lambda d: d["barrier"]["state"]["order"].clear(), "xpost")
        self.corrupt(lambda d: d["ledger"]["state"].update(result="accepted"), "xearly")

    def test_missing_faults(self):
        def unkill(d):
            k = d["plan"]["victim"]
            e = next(e for e in d["events"] if e["event"] == k + "-exit" and e["signal"] == "SIGKILL")
            e["signal"] = None

        self.corrupt(unkill, "xq20261226n000")
        self.corrupt(unkill, "xq20261226n001")
        self.corrupt(lambda d: audit.only(d["events"], "interrupted").update(to="running"), "xq20261226n014")
        self.corrupt(lambda d: audit.only(d["events"], "replayed")["vm"].update(id="other"), "xq20261226n013")
        self.corrupt(lambda d: d["events"].remove(audit.rows(d["events"], "inject")[0]), "xdrill11")

    def test_live_owner_and_quorum(self):
        for run in ("xfence1", "xfence2"):
            self.corrupt(lambda d: d["fence"].update(unchanged="99"), run)
            self.corrupt(lambda d: audit.only(d["events"], "broker-error").update(broker=1), run)
            self.corrupt(
                lambda d: audit.rows(d["events"], "consensus-read")[1].update(code="linearizable"), run
            )

    def test_refusals_and_migration(self):
        self.corrupt(lambda d: d["ledger"]["state"]["choice"].update(pick=1), "xambiguous")
        self.corrupt(lambda d: d["ledger"]["state"].update(result="accepted"), "ximpossible")
        self.corrupt(lambda d: d["ledger"]["state"].update(price=7606), "xdrift")
        self.corrupt(
            lambda d: d["ledger"]["state"]["completed"][1]["observation"]["audit"].update(mismatches=1),
            "xmigrate",
        )
        self.corrupt(lambda d: d["ledger"]["state"]["receipt"]["audit"].update(writer="0"), "xmigrate2")
        self.corrupt(lambda d: audit.only(d["events"], "released").update(at=0), "xslow")


if __name__ == "__main__":
    unittest.main()
