"""Reconstruct every published CSV row from its audited guest records."""
import csv
from pathlib import Path

from verify import read

ROOT = Path(__file__).resolve().parent
HEADER = [
    "Run", "Items", "Intervention", "Method", "VM", "Point", "Guest",
    "Same live state", "Business checks passed", "Order count", "Order cents",
    "Committed rankings", "Original column count", "Final column count",
    "Batch ms including verification",
]


def records():
    for name in ("qa1", "qa2", "qa3", "qa4", "qa5", "qscale",
                 "qb1", "qb2", "qp1", "qp2", "qp3", "qp4"):
        folder = ROOT / "evidence" / name
        size = read(folder / "plan.json")["n"]
        price = name.startswith("qp")
        if name.startswith("qb"):
            batches = {t["method"]: t["totalMs"] for t in read(folder / "trials.json")}
        else:
            decision = read(folder / "decision.json")
            batches = {"virtax": decision["elapsedMs" if price else "totalMs"]}
        for method, duration in batches.items():
            prefix = ("arm" if price else "vm") if method == "virtax" else method
            for i in range(8):
                branch = read(folder / f"{prefix}{i}.json")
                if price:
                    before = read(folder / f"arm{i}-before.json")["before"]
                    matched = before == read(folder / "source.json")["cut"]
                    accepted = decision["ok"][i]
                else:
                    matched, accepted = branch["matched"], branch["eligible"]
                outcome = branch["observed" if price else "outcome"]
                schema, machine = outcome["schema"], branch["m"]
                values = [name, size, branch["op"], method, i, machine["point"],
                          machine["vm"], matched, accepted, schema["orders"],
                          schema["cents"], outcome["features"]["count"], 3,
                          len(schema["columns"]), duration]
                yield ["" if value is None else str(value) for value in values]


if __name__ == "__main__":
    with (ROOT / "results.csv").open(newline="", encoding="utf-8") as f:
        table = list(csv.reader(f))
    assert table[0] == HEADER and len(table) == 129
    for line, (expected, published) in enumerate(zip(records(), table[1:], strict=True), 2):
        assert expected == published, f"results.csv disagrees with guest records on line {line}"
    print("PASS · 128 CSV rows match the original guest records and batch clocks.")
