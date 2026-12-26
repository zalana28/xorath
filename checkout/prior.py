"""Check the single-observation pricing baseline on the four v9.2 fixtures.

Use python3 -B checkout/prior.py from the repository root.
This analysis reads recorded outputs, and performs no VM or database operations.
Only the keep-both commit observation and quote are supplied to the predictor.
It assumes additive feeds and a required worker commit. It predicts prices and
candidate choices only. It cannot certify session continuity or client replies.
"""
import json
import sys
from pathlib import Path


def predict(quote, observed):
    deltas = observed["adjustments"]
    a, b = deltas["feed_a"], deltas["feed_b"]
    base = observed["price"] - a - b
    prices = {"neither": base + a + b, "a": base + b, "b": base + a, "both": base}
    valid = [action + "-commit" for action, price in prices.items() if price == quote]
    return prices, valid[0] if len(valid) == 1 else None


def read(folder, stem):
    return json.loads((folder / (stem + ".json")).read_bytes())


def main(root):
    predicted = []
    for name in ("qp1", "qp2", "qp3", "qp4"):
        folder = root / name
        plan = read(folder, "plan")
        index = plan["actions"].index("neither-commit")
        obs = read(folder, f"arm{index}")["observed"]["schema"]
        prices, choice = predict(plan["contract"]["cents"], obs)
        predicted.append((folder, index, prices, choice))
    # Compare the fixed predictions to the other arms and to the recorded decision.
    total = correct = decisions = 0
    for folder, index, prices, choice in predicted:
        actions = read(folder, "plan")["actions"]
        pick = read(folder, "decision")["pick"]
        expected = actions[pick] if pick is not None else None
        decisions += choice == expected
        for i, op in enumerate(actions):
            if i == index:
                continue
            receipt = read(folder, f"arm{i}")["observed"]["replies"]["checkout"]
            correct += prices[op.split("-")[0]] == receipt["cents"]
            total += 1
        print(folder.name, "observed VM", index, "predicted", choice, "actual", expected)
    print("Decisions", decisions, "/ 4. Other checkout prices", correct, "/", total)
    return 0 if (decisions, correct, total) == (4, 28, 28) else 1


if __name__ == "__main__":
    default = Path(__file__).resolve().parent.parent / "postgres" / "evidence"
    sys.exit(main(Path(sys.argv[1]) if len(sys.argv) > 1 else default))
