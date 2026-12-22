"use client";
import { receipts, roles } from "../src/receipts";
import { useEffect, useState, useRef } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Cpu,
  Database,
  Download,
  FileCheck2,
  Fingerprint,
  FlaskConical,
  GitFork,
  History,
  Layers3,
  LockKeyhole,
  Play,
  RotateCcw,
  ScanSearch,
  Shuffle,
  Split,
  Square,
  Terminal,
  Waypoints,
  X,
} from "lucide-react";
import type { Probe } from "../src/engine";
const fmt = (n: number) => n.toLocaleString("en-US"),
  delta = (v: number) => (v > 0 ? "+" : "") + v + "¢";
const colors = ["#65ebc8", "#af9bfd", "#ffbc70", "#82c5ff"];
const modes = ["Investigation", "Benchmarks", "Run history"];
const short = (k: string) => k.slice(0, 8);
const nameOf = (x: any) =>
  x.reader
    ? x.kind === "dense"
      ? "Block + dense"
      : "Block + hash"
    : x.id === "A"
      ? "Sequential"
      : x.id === "B"
        ? "Parallel"
        : x.id === "C"
          ? "Fixed batch"
          : x.id === "D"
            ? "Adaptive batch"
            : x.kind === "dense"
              ? "Dense array"
              : "Batch " + x.batch;
async function api(u: string, b?: any) {
  const response = await fetch(
    "/api/" + u,
    b
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forkline": "1",
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify(b),
        }
      : { cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
function exportFile(record: any) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }),
  );
  a.download = "forkline-" + short(record.record.id) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function Flow({
  run,
  active,
  out,
  open,
}: {
  run: any;
  active: boolean;
  out: any;
  open: (n: number) => void;
}) {
  const { point, forks, invalid } = receipts(run?.events ?? []);
  const live = run?.platform === "virtax";
  const phase = (i: number) =>
    !live
      ? ""
      : forks[i]
        ? "confirmed"
        : invalid
          ? "unknown"
          : active && point && i === forks.length
            ? "next"
            : "waiting";
  const note = invalid
    ? "Missing restore confirmation"
    : point
      ? forks.length + " of 4 P50 restores confirmed"
      : "Awaiting P50 checkpoint";
  return (
    <>
      <div className="flow">
        <svg
          className="waves"
          aria-hidden
          viewBox="0 0 680 245"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="s">
              <stop stopColor="#7f98b8" />
              <stop stopColor="#c4e2ff" offset="1" />
            </linearGradient>
          </defs>
          {Array.from({ length: 34 }, (_, i) => (
            <path
              d={
                "M54 122 C 99 " +
                (68 + i * 3.3) +
                " 144 " +
                (176 - i * 3.3) +
                " 205 122"
              }
              key={i}
              stroke="url(#s)"
              strokeOpacity=".62"
              fill="none"
              strokeWidth=".8"
            />
          ))}
          {colors.map((color, j) => (
            <g key={j} className={phase(j)}>
              {Array.from({ length: 37 }, (_, i) => {
                const d = i - 18,
                  z = 30.625 + j * 61.25;
                return (
                  <path
                    key={i}
                    d={
                      "M205 122 C 300 " +
                      (122 + d * 1.6) +
                      " 299 " +
                      (z + d * 2.9) +
                      " 394 " +
                      (z + d * 0.42) +
                      " S 462 " +
                      (z - d * 1.65) +
                      " 525 " +
                      z
                    }
                    stroke={color}
                    strokeOpacity=".74"
                    strokeWidth=".76"
                    fill="none"
                  />
                );
              })}
              <path
                className="current"
                d={
                  "M205 122 C 300 122 299 " +
                  (30.625 + j * 61.25) +
                  " 394 " +
                  (30.625 + j * 61.25) +
                  " S 462 " +
                  (30.625 + j * 61.25) +
                  " 525 " +
                  (30.625 + j * 61.25)
                }
                fill="none"
                stroke={color}
                strokeWidth="3"
              />
            </g>
          ))}
        </svg>
        <span className="node source">
          <Database size={20} />
          <small>Source</small>
        </span>
        <span className="node mid">
          <Layers3 size={20} />
          <small>P50</small>
        </span>
        {["Hash table", "Dense array", "Private edit", "Clean replay"].map(
          (label, i) => (
            <button
              className="branch"
              data-phase={phase(i)}
              key={i}
              style={{ top: 12.5 + i * 25 + "%", color: colors[i] }}
              onClick={() => open(i)}
            >
              <span>{roles[i]}</span>
              <div>
                {label}
                <small>
                  {out
                    ? out.branches[i].ms.toFixed(2) + " ms"
                    : phase(i) === "confirmed"
                      ? "Restored"
                      : phase(i) === "next"
                        ? "Next"
                        : live
                          ? active
                            ? "Waiting"
                            : "No receipt"
                          : active
                            ? "Running"
                            : ["Reference", "Mutation", "Challenge", "Control"][
                                i
                              ]}
                </small>
              </div>
            </button>
          ),
        )}
      </div>
      {live && (
        <div className="receipts" role="status" aria-atomic="true">
          <span>
            {run.archived ? "Archive" : active ? "Live" : "Run"} · {note}
          </span>
          {forks.length > 0 && (
            <code>
              {roles[forks.length - 1]} · {forks.at(-1)?.machine?.slice(0, 8)} ·{" "}
              {(forks.at(-1)!.readyMs! / 1000).toFixed(2)} s
            </code>
          )}
        </div>
      )}
    </>
  );
}
function Chart({ run, result, active, open }: any) {
  return (
    <article className="panel chart">
      <div className="line">
        <h2>
          <Split />
          Branch map
        </h2>
        <em className={result || active ? "green" : ""}>
          <i />
          {active
            ? "Running"
            : result
              ? "Verified"
              : run?.state === "failed"
                ? "Failed"
                : run?.state === "cancelled"
                  ? "Cancelled"
                  : "Ready"}
        </em>
      </div>
      <Flow run={run} active={active} out={result} open={open} />
      <div className="meta">
        <span>
          Dataset <b>txn-v1</b>
        </span>
        <span>
          Transactions <b>1,000,000</b>
        </span>
        <span>
          Checkpoint <b>500,000</b>
        </span>
      </div>
    </article>
  );
}
function Trace({
  steps,
  active,
  result,
}: {
  steps: Probe[];
  active: boolean;
  result: any;
}) {
  const [all, setAll] = useState(false);
  const [pos, setPos] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const total = steps.length;
  useEffect(() => {
    if (!playing || !result) return;
    const t = setInterval(
      () => setPos((n) => Math.min(total, (n ?? 0) + 1)),
      390,
    );
    return () => clearInterval(t);
  }, [playing, result, total]);
  useEffect(() => {
    if (pos === total) setPlaying(false);
  }, [pos, total]);
  useEffect(() => {
    if (!result) {
      setPlaying(false);
      setPos(null);
      setAll(false);
    }
  }, [result]);
  if (result && pos !== null) steps = steps.slice(0, pos);
  const latest = steps.at(-1),
    lo = latest?.lo ?? 500000,
    hi = latest?.hi ?? 999999;
  return (
    <article className="panel trace">
      <div className="line">
        <h2>
          <ScanSearch />
          Query trace
        </h2>
        <em>
          <strong>{steps.length}</strong> / 19 questions
        </em>
      </div>
      <div className="range">
        <div>
          <b>{fmt(hi - lo + 1)}</b>{" "}
          {hi === lo ? "possible index" : "possible indices"}
        </div>
        <code>
          {fmt(lo)} — {fmt(hi)}
        </code>
      </div>
      <div className="meter">
        {Array.from({ length: 19 }, (_, k) => (
          <span key={k} className={steps.length > k ? "used" : ""} />
        ))}
      </div>
      {result && (
        <div className="scrub">
          <button
            className="secondary"
            onClick={() => {
              if (!playing && (pos === null || pos === total)) setPos(0);
              setPlaying(!playing);
            }}
          >
            {playing ? <Square /> : <Play />}
            {playing ? "Pause" : "Replay trace"}
          </button>
          <input
            aria-label="Trace position"
            type="range"
            min={0}
            max={total}
            value={pos ?? total}
            onChange={(e) => {
              setPlaying(false);
              setPos(Number(e.target.value));
            }}
          />
        </div>
      )}
      {!steps.length ? (
        <p className="hint">
          {active
            ? "Waiting for branch totals…"
            : "Each yes or no answer cuts the remaining search range in half."}
        </p>
      ) : (
        <>
          <div className="row head">
            <span>Query</span>
            <span>Through index</span>
            <span>Totals</span>
            <span>Remaining</span>
          </div>
          {[...steps]
            .reverse()
            .slice(0, all ? 19 : 3)
            .map((s, k) => (
              <div className="row" key={s.m}>
                <code>{String(steps.length - k).padStart(2, "0")}</code>
                <code>{fmt(s.m)}</code>
                <span className={s.different ? "orange" : "green"}>
                  {s.different ? "Different" : "Equal"}
                </span>
                <code>{fmt(s.hi - s.lo + 1)}</code>
              </div>
            ))}
          {steps.length > 3 && (
            <button className="text" onClick={() => setAll(!all)}>
              {all ? "Show latest three" : "Show full trace"}
            </button>
          )}
        </>
      )}
      {result && (
        <details>
          <summary>Branch checksums &amp; clean replay</summary>
          {result.branches.map((b: any) => (
            <div className="checksum" key={b.id}>
              <b>{b.id === "R" ? "R · Clean replay" : b.id}</b>
              <code>{b.checksum}</code>
            </div>
          ))}
        </details>
      )}
    </article>
  );
}
function Lineage({ r, events }: any) {
  const branches = events.filter((e: any) => e.what === "Fork ready").slice(1);
  const point = events.find((e: any) => e.stage === "P50" && e.point);
  return (
    <article className="panel trace family">
      <div className="line">
        <h2>
          <GitFork />
          Four forks from P50
        </h2>
        <em className="green">
          <Check size={14} />
          Hooks verified
        </em>
      </div>
      <p>
        Each machine resumed from <code>{point.point}</code> with marker{" "}
        <code>{r.checkpoint.marker}</code> at byte {fmt(r.branches[0].offset)}.
      </p>
      <div className="row head">
        <span>Role</span>
        <span>Machine</span>
        <span>Boot disk</span>
        <span>Ready in</span>
      </div>
      {branches.map((f: any, i: number) => (
        <div className="row" key={f.machine}>
          <b>{["H · Hash", "D · Dense", "J · Edit", "R · Replay"][i]}</b>
          <code>{f.machine}</code>
          <code>{f.disk}</code>
          <code>{(f.readyMs / 1000).toFixed(2)} s</code>
        </div>
      ))}
      <p className="hint">
        Ready time includes network creation, disk copy, machine start and
        confirmation from the recorder.
      </p>
    </article>
  );
}
function Bench({ r, active, events, submit, cancel, reset, ready }: any) {
  const [max, setMax] = useState(38);
  const step = events?.filter((e: any) => e.count !== undefined).at(-1);
  return (
    <>
      <div className="grid">
        <article className="panel">
          <h2>
            <FlaskConical />
            Strategy comparison
          </h2>
          <p className="desc">
            One million transactions per run. Every result must match the
            reference before it can be ranked.
          </p>
          {(!r
            ? [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }]
            : [...r.g1, ...r.g2]
          ).map((v: any, i: number) => (
            <div key={i} className="benchrow">
              <code>
                {v.phase || "G1"} · {v.id}
              </code>
              <span>{nameOf(v)}</span>
              <div>
                {r && (
                  <b
                    style={{
                      width:
                        (v.ms /
                          Math.max(
                            ...[...r.g1, ...r.g2].map((s: any) => s.ms),
                          )) *
                          100 +
                        "%",
                      background: v.phase === "G1" ? colors[1] : colors[0],
                    }}
                  />
                )}
              </div>
              <code>{r ? v.ms.toFixed(2) + " ms" : "—"}</code>
            </div>
          ))}
          <p className="hint">
            {r
              ? r.inputPolicy === "sha256-before-trial"
                ? "Median processing time after a full input checksum in each trial. Shorter bars are faster."
                : "Median of three completed runs per strategy. Shorter bars are faster."
              : "G2 tests a block reader and dense storage, together and separately."}
          </p>
        </article>
        <article className="panel action">
          {r ? (
            <>
              <h2>
                <FileCheck2 />
                Validation
              </h2>
              <h3>
                {r.verdict.confirmed
                  ? "Processing gain confirmed"
                  : "No confirmed speedup"}
              </h3>
              <p>
                {r.final} won {r.verdict.wins} of 5 pairs against A. Median
                processing time {r.verdict.gain > 0 ? "fell" : "rose"} by{" "}
                {Math.abs(r.verdict.gain).toFixed(2)}%. Confirmation requires
                four wins and at least 5%.
              </p>
              {r.wallVerdict && (
                <p>
                  Across the full trial, including setup and cleanup, {r.final}{" "}
                  won {r.wallVerdict.wins} of 5 pairs. Median time{" "}
                  {r.wallVerdict.gain > 0 ? "fell" : "rose"} by{" "}
                  {Math.abs(r.wallVerdict.gain).toFixed(2)}% ·{" "}
                  {r.wallVerdict.confirmed ? "confirmed" : "inconclusive"}
                </p>
              )}
              <div className="meta">
                <span>
                  Runs{" "}
                  <b>
                    {r.runs.length} / {r.maxRuns}
                  </b>
                </span>
                <span>
                  Parent <b>{r.parent}</b>
                </span>
              </div>
              <button className="primary" onClick={reset}>
                <RotateCcw />
                New benchmark
              </button>
            </>
          ) : (
            <>
              <h2>
                <Cpu />
                Run budget
              </h2>
              <p>
                Reserve ten runs for five fresh validation pairs. Each new
                strategy needs a warm-up and three trials.
              </p>
              <label>
                Execution limit <b>{max} runs</b>
              </label>
              <input
                aria-label="Execution limit"
                type="range"
                min="34"
                max="46"
                step="4"
                disabled={active}
                value={max}
                onChange={(e) => setMax(Number(e.target.value))}
              />
              {active ? (
                <>
                  <p role="status">
                    {step
                      ? step.phase +
                        " · " +
                        step.what +
                        " · " +
                        step.count +
                        " completed"
                      : "Preparing input…"}
                  </p>
                  <button className="secondary" onClick={cancel}>
                    Cancel benchmark
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  disabled={!ready}
                  onClick={() => submit({ limit: max })}
                >
                  <Play />
                  Run benchmark
                </button>
              )}
            </>
          )}
        </article>
      </div>
      {r && (
        <article className="panel trace">
          <h2>
            <Activity />
            Validation pairs
          </h2>
          <p className="hint">
            Seed {r.seed} · Each pair runs in alternating order. The first table
            measures processing time.
          </p>
          <PairTable rows={r.pairs} candidate={r.final} />
          {r.wallVerdict && (
            <>
              <h3>Full trial time</h3>
              <p className="hint">
                Includes setup, input checks, processing, result retrieval and
                cleanup for each run.
              </p>
              <PairTable
                rows={r.pairs.map((_: unknown, k: number) => {
                  const trials = r.runs.filter(
                    (t: any) => t.phase === "validation" && t.round === k + 1,
                  );
                  return {
                    control: trials.find((t: any) => t.id === "A").wallMs,
                    candidate: trials.find((t: any) => t.id === r.final).wallMs,
                  };
                })}
                candidate={r.final}
              />
            </>
          )}
          <h3>G2 allocation</h3>
          {r.decisions.map((v: any) => (
            <p key={v.id}>
              {v.id} · {v.reason} · {v.accepted ? "Admitted" : "Deferred"}
            </p>
          ))}
        </article>
      )}
    </>
  );
}
function PairTable({
  rows,
  candidate,
}: {
  rows: { control: number; candidate: number }[];
  candidate: string;
}) {
  return (
    <>
      <div className="row head">
        <span>Pair</span>
        <span>Control A</span>
        <span>{candidate}</span>
        <span>Winner</span>
      </div>
      {rows.map((p, k) => (
        <div key={k} className="row">
          <code>{k + 1}</code>
          <code>{p.control.toFixed(2)} ms</code>
          <code>{p.candidate.toFixed(2)} ms</code>
          <span>
            {p.control === p.candidate
              ? "Tie"
              : p.control < p.candidate
                ? "A"
                : candidate}
          </span>
        </div>
      ))}
    </>
  );
}
type Summary = NonNullable<
  ReturnType<typeof import("../src/batchEvidence").batchSummary>
>;
function BatchResults({ workers }: { workers: Summary[] }) {
  const [selected, select] = useState(0);
  const data = workers[selected];
  const labels = ["Worker A", "Worker B", "Original"];
  const times = [
    { label: "Serial · two Points", ms: data.separate },
    { label: "Parallel · two Points", ms: data.concurrent },
    { label: "Parallel · one Point", ms: data.pooled },
  ];
  const largest = Math.max(...times.map((t) => t.ms));
  const change = 100 * (1 - data.pooled / data.separate);
  const seconds = (ms: number) => (ms / 1000).toFixed(2) + " s";
  return (
    <article className="panel trace throughput" aria-labelledby="batch-title">
      <h2 id="batch-title">
        <Layers3 /> Time to finish 20 jobs
      </h2>
      <div className="worker-picker" role="group" aria-label="Boxd worker">
        {labels.map((name, n) => (
          <button
            key={name}
            aria-pressed={selected === n}
            onClick={() => select(n)}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="desc">
        Boxd archive · Two batches of ten M1 jobs, each with a fresh VM. Times
        include source setup, input checks, execution and cleanup.
      </p>
      <div className="batch-list">
        {times.map((t, i) => (
          <div className="batch-item" key={t.label}>
            <span>{t.label}</span>
            <div aria-hidden="true">
              <b
                style={{
                  width: (100 * t.ms) / largest + "%",
                  background: [colors[1], "#a4afc1", colors[0]][i],
                }}
              />
            </div>
            <code>{seconds(t.ms)}</code>
          </div>
        ))}
      </div>
      <p className="hint">
        Running two VMs at a time from one Point took{" "}
        {Math.abs(change).toFixed(1)}% {change >= 0 ? "less" : "more"} time than
        running jobs serially from two Points. One measured schedule per
        configuration.
      </p>
      <details>
        <summary>Compare group time and single VM latency</summary>
        <table>
          <caption>Median duration across the paired trials</caption>
          <thead>
            <tr>
              <th scope="col">Schedule</th>
              <th scope="col">Two jobs</th>
              <th scope="col">One VM</th>
            </tr>
          </thead>
          <tbody>
            {[data.serial, data.parallel].map((t, i) => (
              <tr key={i}>
                <th scope="row">{i === 0 ? "Serial" : "Parallel"}</th>
                <td>{seconds(t.pair)}</td>
                <td>{seconds(t.vm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          Both schedules started from a ready Point. Each pair compared the time
          to finish two jobs. A single VM can take longer when the jobs overlap.
        </p>
        {data.outcomes.map((o, i) => (
          <p className="hint" key={i}>
            Series {i + 1} · Parallel won {o.wins}/5 pairs ·{" "}
            {Math.abs(o.gain).toFixed(2)}% {o.gain >= 0 ? "less" : "more"} time
            · {o.confirmed ? "confirmed" : "inconclusive"}
          </p>
        ))}
      </details>
    </article>
  );
}

export default function Page() {
  const [tab, setTab] = useState(0),
    [cfg, setCfg] = useState<any>(),
    [target, setTarget] = useState("local"),
    [run, setRun] = useState<any>(null),
    [items, setItems] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [custom, setCustom] = useState(false),
    [idx, iSet] = useState(""),
    [amt, aSet] = useState(""),
    [detail, setDetail] = useState(-1);
  const dial = useRef<HTMLDialogElement>(null),
    current = useRef("");
  const r = run?.evidence?.record.result,
    events = run?.events || [],
    steps: Probe[] =
      r?.answers?.steps ||
      events.filter((e: any) => e.step).map((e: any) => e.step);
  const active = busy || ["queued", "running"].includes(run?.state);
  const [online, setOnline] = useState(true);
  async function load(id: string) {
    const next = await api("runs/" + id);
    if (current.current === id)
      setRun((prev: any) =>
        prev?.id === id &&
        prev?.events?.length > next.events.length &&
        ["queued", "running"].includes(next.state)
          ? prev
          : next,
      );
  }
  function clear() {
    current.current = "";
    setRun(null);
    setError("");
    iSet("");
    aSet("");
  }
  function change(i: number) {
    if (active) return;
    clear();
    setTab(i);
    if (i === 2)
      api("runs")
        .then(setItems)
        .catch((e) => setError(e.message));
  }
  useEffect(() => {
    let disposed = false,
      socket: WebSocket | undefined,
      retry: ReturnType<typeof setTimeout>;
    function connect() {
      if (disposed) return;
      socket = new WebSocket("ws://" + location.host + "/api/live");
      socket.onopen = () => setOnline(true);
      socket.onclose = () => {
        if (!disposed) {
          setOnline(false);
          retry = setTimeout(connect, 1800);
        }
      };
      socket.onmessage = (msg) => {
        const m = JSON.parse(msg.data);
        if (m.id !== current.current) return;
        if (m.done) load(m.id).catch((e) => setError(e.message));
        else
          setRun((v: any) =>
            !v ||
            v.id !== m.id ||
            v.evidence ||
            v.events.some(
              (x: any) => JSON.stringify(x) === JSON.stringify(m.event),
            )
              ? v
              : { ...v, state: "running", events: [...v.events, m.event] },
          );
      };
    }
    api("status")
      .then((d) => {
        if (!disposed) {
          setCfg(d);
          connect();
          api("runs")
            .then((data) => {
              const a = data.find((v: any) =>
                ["queued", "running"].includes(v.state),
              );
              if (a && !current.current) {
                current.current = a.id;
                setTab(a.kind === "challenge" ? 0 : 1);
                setTarget(a.platform);
                load(a.id);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() =>
        setError("Controller offline. Reload when the service is ready."),
      );
    return () => {
      disposed = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (current.current) load(current.current).catch(() => setOnline(false));
    }, 700);
    return () => clearInterval(timer);
  }, [active]);
  async function submit(opts: any) {
    setError("");
    setBusy(true);
    try {
      const kind = tab === 0 ? "challenge" : "benchmark";
      const { id } = await api("runs", { kind, platform: target, ...opts });
      current.current = id;
      setRun({ id, state: "queued", events: [], kind, platform: target });
      iSet("");
      aSet("");
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const cancel = () =>
    api("runs/" + run.id + "/cancel", {}).catch((e) => setError(e.message));
  function open(i: number) {
    setDetail(i);
    dial.current?.showModal();
  }
  const kind = tab === 0 ? "challenge" : "benchmark";
  const series: Record<string, string> = {
    "benchmark-verified": "Verified input · seed 731042",
    "benchmark-verified-repeat": "Verified input · seed 220127",
    "benchmark-731042": "First read · seed 731042",
    "benchmark-220127": "First read · seed 220127",
    "benchmark-pilot": "Pilot · 42 trials",
    benchmark: "Original · 34 trials",
    challenge: "Original · index 731042",
    "challenge-first": "Lower boundary · +1¢",
    "challenge-minimum": "Lower boundary · −1¢",
    "challenge-maximum": "Upper boundary · +1¢",
    "challenge-last": "Upper boundary · −1¢",
    "challenge-repeat": "Repeat · index 731042",
    "challenge-random": "Live UI · random",
    "challenge-custom": "Live UI · custom",
  };
  const choices: string[] = (cfg?.archive || []).filter((key: string) =>
    key.startsWith(kind),
  );
  async function recorded(key: string) {
    clear();
    setBusy(true);
    try {
      setRun(await api("archive/" + key));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function showHistory(a: any) {
    setError("");
    current.current = a.id;
    setTarget(a.platform);
    setTab(a.kind === "challenge" ? 0 : 1);
    load(a.id).catch((e) => setError(e.message));
  }
  const branchInfo = [
    "The hash table continues from the half-way checkpoint. Its output is the control.",
    "The dense branch converts the partial totals into two indexed arrays before continuing. Its output must match H.",
    "This branch uses the dense layout and applies one hidden change. Only the investigator’s yes/no comparisons are displayed until the answer is locked.",
    "R independently replays the unedited input from P50. Its output must match H and D. A mismatch invalidates the investigation.",
  ];
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <svg
              width="34"
              height="34"
              viewBox="0 0 36 36"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.6"
              strokeLinecap="round"
            >
              <path d="M3 18H32M3 18C21 18 13 5 32 5M3 18C21 18 13 31 32 31" />
            </svg>
            Forkline
          </div>
          <nav>
            {modes.map((label, i) => {
              const Icon = [Waypoints, FlaskConical, History][i];
              return (
                <button
                  key={label}
                  aria-current={i === tab ? "page" : undefined}
                  disabled={active}
                  onClick={() => change(i)}
                >
                  <Icon />
                  {label}
                </button>
              );
            })}
          </nav>
          <div className="runtime">
            <i className={cfg && online ? "on" : ""} />
            {run?.archived ? (
              "Virtax archive"
            ) : cfg?.virtax ? (
              <select
                aria-label="Runtime"
                value={target}
                disabled={active || !!r}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="local">Local processes</option>
                <option value="virtax">Virtax cluster</option>
              </select>
            ) : !cfg ? (
              "Connecting"
            ) : online ? (
              "Local processes"
            ) : (
              "Reconnecting"
            )}
          </div>
          <button
            className="help"
            aria-label="How it works"
            onClick={() => open(-1)}
          >
            <CircleHelp />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="title">
          <div>
            <h1>
              {["Find the hidden edit", "Benchmark lab", "Run history"][tab]}
            </h1>
            <p>
              {
                [
                  "One change in 500,000 transactions. Can the investigator find it in 19 questions?",
                  "Evolve a strategy and compare it with a fresh control.",
                  "Reopen a run and inspect the evidence saved in this browser session.",
                ][tab]
              }
            </p>
          </div>
          {tab < 2 && !r && !active && cfg?.archive?.includes(kind) && (
            <button className="secondary" onClick={() => recorded(choices[0])}>
              <FileCheck2 />
              View Virtax run
            </button>
          )}
          {r && (
            <button
              className="secondary"
              onClick={() => exportFile(run.evidence)}
            >
              <Download />
              Export evidence
            </button>
          )}
        </div>
        {run?.archived && (
          <div className="saved">
            <select
              aria-label="Archived experiment"
              value={run.key}
              onChange={(e) => recorded(e.target.value)}
            >
              {choices.map((k) => (
                <option key={k} value={k}>
                  {series[k]}
                </option>
              ))}
            </select>
            <span>
              <FileCheck2 size={18} />
              Recorded on Virtax · {events[0].at.slice(0, 10)} UTC
            </span>
            <span>
              {events.filter((e: any) => e.what === "Point ready").length}{" "}
              {r.kind === "benchmark" ? "Point" : "Points"} ·{" "}
              {events.filter((e: any) => e.what === "Fork ready").length} forks
              · Inventory empty
            </span>
            <button
              className="text"
              onClick={() => {
                const el = document.querySelector(".log");
                el?.setAttribute("open", "open");
                el?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              Inspect log ↓
            </button>
          </div>
        )}
        {(error || run?.error) && <div role="alert">{error || run.error}</div>}
        {tab === 0 ? (
          <>
            <div className="grid">
              <Chart run={run} result={r} active={active} open={open} />
              <article className="panel action">
                {r ? (
                  <>
                    <h2 className="green">
                      <Check />
                      Edit located
                    </h2>
                    <h3 className="answer">{fmt(r.answers.index)}</h3>
                    <p>Transaction index · Group {r.group}</p>
                    <div className="value">
                      {fmt(r.before)}¢ <ArrowRight /> {fmt(r.after)}¢{" "}
                      <b>{delta(r.answers.delta)}</b>
                    </div>
                    <p>
                      All {steps.length} probes verified. Clean replay matched
                      the reference.
                    </p>
                    <button className="primary" onClick={clear}>
                      <RotateCcw />
                      New investigation
                    </button>
                  </>
                ) : active ? (
                  <>
                    <h2>
                      <Activity />
                      Investigating
                    </h2>
                    <p role="status">
                      {steps.length
                        ? "Private totals compared through row " +
                          fmt(steps.at(-1)!.m)
                        : events.at(-1)?.what || "Waiting for the runner…"}
                    </p>
                    <h3 className="answer">
                      {steps.length} <small>/ 19</small>
                    </h3>
                    <p>
                      {events.find((e: any) => e.delta)
                        ? "Final difference " +
                          delta(events.find((e: any) => e.delta).delta)
                        : "Checking the reference and edited branches."}
                    </p>
                    <button
                      className="secondary"
                      disabled={!run}
                      onClick={cancel}
                    >
                      <Square />
                      Cancel run
                    </button>
                  </>
                ) : (
                  <>
                    <h2>
                      <LockKeyhole />
                      Secret edit
                    </h2>
                    <p>
                      Choose how to change one transaction after the checkpoint.
                    </p>
                    <div className="switch">
                      {[false, true].map((v, i) => (
                        <button
                          key={i}
                          aria-pressed={custom === v}
                          onClick={() => {
                            setCustom(v);
                            setError("");
                          }}
                        >
                          {v ? <Fingerprint /> : <Shuffle />}
                          {v ? "Custom" : "Random"}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submit(
                          custom
                            ? {
                                edit: {
                                  index: Number(idx),
                                  delta: Number(amt),
                                },
                              }
                            : {},
                        );
                      }}
                    >
                      {custom ? (
                        <div className="fields">
                          <label>
                            Index
                            <input
                              type="number"
                              required
                              min={500000}
                              max={999999}
                              value={idx}
                              onChange={(e) => iSet(e.target.value)}
                              placeholder="500000"
                            />
                          </label>
                          <label>
                            Change (¢)
                            <input
                              type="number"
                              required
                              min={-99999}
                              max={99999}
                              value={amt}
                              onChange={(e) => aSet(e.target.value)}
                              placeholder="+37"
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="pairs">
                          <div>
                            Index range <code>500,000 – 999,999</code>
                          </div>
                          <div>
                            Value change <code>± 37¢</code>
                          </div>
                        </div>
                      )}
                      <button className="primary" type="submit" disabled={!cfg}>
                        <Play fill="currentColor" />
                        Start investigation
                      </button>
                    </form>
                  </>
                )}
              </article>
            </div>
            <Trace key={run?.id} steps={steps} active={active} result={r} />
            {r && run.platform === "virtax" && (
              <Lineage r={r} events={events} />
            )}
          </>
        ) : tab === 1 ? (
          <Bench
            r={r}
            active={active}
            events={events}
            submit={submit}
            cancel={cancel}
            reset={clear}
            ready={!!cfg}
          />
        ) : (
          <article className="panel">
            <h2>
              <Clock3 />
              Recent executions
            </h2>
            {!items.length ? (
              <p>
                No runs yet. Start an investigation to save your first trace.
              </p>
            ) : (
              items.map((a) => (
                <button
                  className="history"
                  key={a.id}
                  onClick={() => showHistory(a)}
                >
                  <code>{short(a.id)}</code>
                  <span>
                    {a.kind === "challenge" ? "Investigation" : "Benchmark"} ·{" "}
                    {a.platform}
                  </span>
                  <small>{new Date(a.created).toLocaleString("en-GB")}</small>
                  <b>{a.state}</b>
                  <ChevronRight />
                </button>
              ))
            )}
          </article>
        )}
        {tab === 1 && !run && !active && cfg?.workers && (
          <BatchResults workers={cfg.workers} />
        )}
        {run && !active && (
          <details className="panel log">
            <summary>
              Execution log · {short(run.id)} · {run.platform}
            </summary>
            {events.map((e: any, i: number) => (
              <div key={i}>
                <code>{e.at.slice(11, 23)} UTC</code> {e.what}
                {e.stage ? " · " + e.stage : ""}
                {e.hook ? " · " + e.hook : ""}
                {(e.point || e.machine) && (
                  <code> · {e.point || e.machine}</code>
                )}
                {e.from && <code> ← {e.from}</code>}
                {(e.readyMs || e.captureMs) && (
                  <code>{Math.round(e.readyMs || e.captureMs)} ms</code>
                )}
              </div>
            ))}
          </details>
        )}
        <footer>
          <span>
            XØRATH <b>/</b> 3.1 · Championship Edition
          </span>
          <button onClick={() => open(-1)}>
            How it works <ArrowUpRight />
          </button>
        </footer>
      </main>
      <dialog ref={dial}>
        <div className="line">
          <h2>
            {detail < 0
              ? "How Forkline works"
              : [
                  "H · Hash table",
                  "D · Dense array",
                  "J · Private edit",
                  "R · Clean replay",
                ][detail]}
          </h2>
          <button aria-label="Close" onClick={() => dial.current?.close()}>
            <X />
          </button>
        </div>
        {detail < 0 ? (
          <>
            <p>
              A runner pauses after 500,000 of one million transactions. H
              continues with a hash table. D copies the state into arrays. J
              changes one amount. R replays the unedited branch to check for
              leaks.
            </p>
            <p>
              The investigator receives the final difference and asks whether
              two running totals differ through an index. Each answer eliminates
              half the remaining positions. A fourth branch checks that the
              original data stayed intact.
            </p>
            <p>
              {run?.archived
                ? "You are inspecting a saved execution. No machines are created by this view."
                : target === "local"
                  ? "Local mode uses native process forks on this computer. No Virtax VM is running in this mode."
                  : "Virtax mode creates separate machines from a captured Point."}
            </p>
          </>
        ) : (
          <p>{branchInfo[detail]}</p>
        )}
      </dialog>
    </>
  );
}
