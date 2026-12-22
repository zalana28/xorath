[![XØRATH 3.1 Championship Edition — Forkline restores four Virtax machines from the same checkpoint](docs/forkline.svg)](https://zalana28.github.io/xorath/)

<p align="center">
  <a href="https://zalana28.github.io/xorath/"><strong>Try the interactive replay</strong></a>
  &nbsp; · &nbsp;
  <a href="https://github.com/zalana28/xorath/releases/download/v3.1.0/Forkline-v3.1-Championship.mp4">65-second video</a>
  &nbsp; · &nbsp;
  <a href="docs/CHAMPIONSHIP.md">Benchmark report</a>
  &nbsp; · &nbsp;
  <a href="https://github.com/zalana28/xorath/actions/workflows/verify.yml"><img alt="Verify Forkline" src="https://github.com/zalana28/xorath/actions/workflows/verify.yml/badge.svg?branch=main" align="middle"></a>
</p>

# Can you find one hidden edit in a million transactions?

Forkline pauses a running C++ program after row 500,000. [Virtax](https://github.com/boxd-sh/virtax) captures its memory and disk in a **Point**. Four private machines resume from the same byte. Only one receives a secret change.

A separate investigator gets the final difference and can ask one question at a time. *Do the two running totals still match through this index?* It has **19 questions** to identify the edited transaction before the controller reveals the answer.

## Try it in a minute

1. **[Open the replay](https://zalana28.github.io/xorath/)** and select **Private edit**. Press **Play trace** to watch the search narrow from 500,000 possible positions to one.
2. **Compare the branches.** Select **Clean replay**, then **Hash table**. Their output hashes match. Save the full investigation JSON to inspect the recorded VM identities, guest hooks and answers.
3. **Open Benchmarks.** Switch between Worker A, Worker B and the original run to see how sharing a Point affects the group and each individual VM.

The browser replays a recorded Boxd run. It needs no account and starts no machines. You can also [download the standalone HTML](https://github.com/zalana28/xorath/releases/download/v3.1.0/Forkline-v3.1-Jury.html) and open it offline.

<details>
<summary><strong>Reveal the result and inspect the raw trace</strong></summary>

The [random investigation](evidence/qa/virtax-random.json) identified a **37-cent decrease at zero-based index 593,630** in 19 questions. A separate [live browser run](evidence/championship/live/proof.json) found a **37-cent increase at index 731,042**. The [browser observations](evidence/championship/live/observed.json) record each restore as the UI received it.

</details>

## Why a running VM matters

The same process can continue in four different ways without rereading its first half. Each branch inherits the partial totals, byte offset and memory marker. A guest service acknowledges capture and restore. The controller checks that every branch has its own machine, boot disk and network.

| Fork | What changes after restore | Check |
|:---:|---|---|
| **H** | Continue with the original hash table | Match the reference totals |
| **D** | Convert the partial totals to dense counters | Match H despite changing the data structure |
| **J** | Apply one hidden, nonzero edit to the dense branch | Match an independent calculation of the edited totals |
| **R** | Replay the untouched Point after J finishes | Match H and D, detecting any leaked edit |

[![Forkline showing the third of four live restore confirmations on Boxd](docs/restore.png)](docs/CHAMPIONSHIP.md)

**Why 19?** With exactly one edit in the second half, prefix totals agree until the edited row and differ from then on. Binary search can distinguish 500,000 positions because 2¹⁹ = 524,288. The trusted controller knows the edit. The [investigator](src/seeker.mjs) receives only the difference and the answers to its probes. It commits to an index before the reveal.

## What we measured on Boxd

Two new Frankfurt workers completed **200 verified restores from 14 Points**. With a Point ready, two concurrent jobs finished sooner than two serial jobs in **19 of 20 matched comparisons**. Each timed job checked the same million-row input and produced the expected output digest.

| Time to finish 20 jobs | Serial · 2 Points | Parallel · 2 Points | Parallel · 1 Point | Time saved vs. serial |
|---|---:|---:|---:|---:|
| [Worker A](evidence/championship/a/) | 119.40 s | 106.66 s | **78.87 s** | 33.94% |
| [Worker B](evidence/championship/b/) | 116.90 s | 95.79 s | **76.49 s** | 34.57% |
| [Original worker](docs/END-TO-END.md) | 125.06 s | 117.64 s | **87.27 s** | 30.22% |

The two-Point columns sum two ten-job launches. Each worker ran the shared-Point schedule once. These totals include setup, input checks, execution and cleanup on an existing cluster. Reusing a Point saves a second setup, so the full reduction includes both reuse and scheduling.

**The trade-off is individual latency.** On Worker A, the median time for a pair fell from 5.62 to 4.30 seconds while the median time per VM rose from 2.77 to 4.22 seconds. The [full report](docs/CHAMPIONSHIP.md) includes the lost comparison, both run orders and the limits of nested KVM.

## Reproduce the investigation

On macOS or Linux, use Node.js 24+, npm and a C++17 compiler. The local replay regenerates the dataset, forks four native processes and checks the entire question sequence, checkpoint and four output digests against the saved run.

```sh
git clone https://github.com/zalana28/xorath.git
cd xorath
npm ci
npm run native
npm run replay -- evidence/qa/virtax-random.json
```

### Run the console

Install Python 3.11+, PostgreSQL tools, Redis 7 and OpenSSL. As a regular user, run `npm run setup` from the repository root. Open [127.0.0.1:4317](http://127.0.0.1:4317), choose **Custom**, enter `731042` and `37`, then start the investigation. Use **View Virtax run** to compare your local result with the archive.

The console binds to loopback. Live cloud access is off by default. Press Ctrl+C to stop the controller, then run `bash scripts/stop.sh` to stop the private data stores. See the [operator guide](docs/OPERATIONS.md) for a live Virtax cluster, guest service installation and cost controls.

### Run the release checks

With the console stopped and its ports free, run the same checks as [GitHub Actions](.github/workflows/verify.yml).

```sh
npm run setup -- --check
npx playwright install chromium --only-shell
bash scripts/ci-browser.sh
bash scripts/stop.sh
```

CI builds the native engine and Next.js UI, checks TypeScript, tests database initialization, runs the test suite, audits the evidence and exercises Chromium. Live VM creation is a separate operator action. The archived evidence is unsigned. Its hashes let you compare it with a trusted copy.

## Explore the implementation

| Start here | What to look for |
|---|---|
| [Virtax controller](src/virtax.ts) · [Guest recorder](src/recorder.mjs) | Point capture, fork lineage, restore acknowledgements and cleanup |
| [C++ engine](native/engine.cpp) · [Experiment design](docs/EXPERIMENTS.md) | The halfway barrier, input format and strategy selection |
| [Evidence verifier](src/evidence.ts) · [Independent audit](scripts/check-e2e.py) | Search invariants, timing reconstruction, resource identities and tamper checks |
| [Test matrix](docs/RESULTS.md) · [Championship report](docs/CHAMPIONSHIP.md) | T01–T18, recovery after a crash, access controls and negative results |

The access tests used one authorized Boxd account across two organizations and two separately scoped machine tokens. Independent human accounts and distinct physical hosts were outside the test.

---

**XØRATH 3.1 Championship Edition** is our Virtax hackathon entry. We built Forkline’s native engine, controller, guest recorder, investigator, strategy experiments, console and verification tools during the event. The project builds on the open-source [Virtax platform and SDK](https://github.com/boxd-sh/virtax).
