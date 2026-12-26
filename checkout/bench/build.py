"""Use the tagged v9.2 rehearsal driver with an explicit order and counters."""
import sys
from pathlib import Path
root = Path(__file__).resolve().parent
src = root.parents[1] / "postgres/src"
def driver():
    js = (src / "paired.mjs").read_text()
    changes = [
        ("const methods=seed%2?['binary','resume','sql']:['sql','resume','binary'];",
         """const methods=process.argv[6].split(',');
  assert.deepEqual([...methods].sort(),['binary','resume','sql']);"""),
        ("const stamp=t();", "const finish=measure(); const stamp=t();"),
        ("const summary={method,", "const summary={resources:finish(),method,"),
        ("['xq.sh','lab.mjs','paired.mjs']", "['xq.sh','lab.mjs','paired.mjs','resources.mjs']"),
    ]
    for old,new in changes:
        assert js.count(old)==1,old
        js = js.replace(old,new)
    return "import {measure} from './resources.mjs';\n"+js
if __name__ == "__main__":
    target=Path(sys.argv[1])
    target.mkdir(parents=True,exist_ok=True)
    for name in ("lab.mjs","admin.mjs","xq.sh","package-lock.json","package.json"):
        (target/name).write_bytes((src/name).read_bytes())
    (target/"resources.mjs").write_bytes((root/"resources.mjs").read_bytes())
    (target/"paired.mjs").write_text(driver())
