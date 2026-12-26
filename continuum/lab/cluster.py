"""Prepare one private fleet. A separate explicit command runs a loss test."""

from concurrent.futures import ThreadPoolExecutor
import subprocess, pathlib, sys
from fleet import P, require

here = pathlib.Path(__file__).parent


def run(script, *args):
    subprocess.run([sys.executable, "-B", here / (script + ".py"), *args], check=True)


def setup(minutes):
    require(not P.exists(), "choose a fresh operator directory")
    run("fleet", "new", str(minutes))
    run("boot")
    with ThreadPoolExecutor(3) as pool:
        work = [pool.submit(run, s) for s in ("configure", "etcd", "send")]
        for task in work:
            task.result()


if __name__ == "__main__":
    setup(int(sys.argv[1]))
