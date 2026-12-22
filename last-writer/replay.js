"use strict";
const $ = (id) => document.getElementById(id),
  put = (id, text) => {
    $(id).textContent = text;
  };
const records = JSON.parse($("data").textContent),
  { cases, loss: L, report: R } = records,
  rec = R.recovery;
const sec = (t) => (t / 1000).toFixed(2) + " s",
  amount = (x) =>
    "$" +
    (x / 100).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
function field(parent, label, value) {
  const item = document.createElement("div");
  item.className = "figure";
  for (const [tag, text] of [
    ["span", label],
    ["b", value],
  ]) {
    const n = document.createElement(tag);
    n.textContent = text;
    item.append(n);
  }
  $(parent).append(item);
}
const names = [
  "Primary serving",
  "Standby behind",
  "Payment queued",
  "Removal requested",
  "Primary destroyed",
  "Absence verified",
  "Promotion authorized",
  "Standby serving",
  "All payments verified",
];
const notes = [
  "The primary verified 40 new rows. Sending that batch again inserted no duplicates.",
  "The standby holds 23 of the 40 committed rows. Its public write path is still closed.",
  "Payment #170041 reached only the witness. Reopening the SQLite journal preserved all 41 entries.",
  "The client keeps posting to the external journal while Boxd removes the entire primary machine.",
  "Boxd confirmed destruction. The witness still requires a fresh inventory check before it can authorize the standby.",
  "The primary is absent from the Boxd inventory. The standby is running under its original machine ID.",
  "The witness signs the target, epoch and ledger digest. The standby checks the proof before activation.",
  "The standby verified the restored prefix, accepted the writer role and served payment #170041 over HTTP.",
  "A new payment reached the surviving writer. The final digest matches every expected row. Repeated writes inserted zero rows.",
];
const steps = L.timeline.map(({ time }, i) => ({
  time,
  queue: L.accepted.filter(([, t]) => t <= time).length,
  standby: i === 0 ? 0 : i < 7 ? 23 : i === 7 ? L.ticket.limit : L.count,
}));
const choice = [...new Set([170041, 170001, 170040, 170000 + L.count])];
for (const id of choice) $("payment").add(new Option("#" + id, id));
const end = steps.at(-1).time;
const X = (t) => +((t / end) * 594 + 3).toFixed(2),
  Y = (count) => +(143 - (count / L.count) * 135).toFixed(2);
const geom = (points, color) =>
  '<path d="M' +
  points.map(([x, y]) => X(x) + "," + Y(y)).join(" L") +
  '" fill="none" stroke="' +
  color +
  '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
const fixed =
  '<path d="M0 8H600 M0 75H600 M0 143H600" stroke="#355047" stroke-dasharray="3 6"/><rect x="' +
  X(steps[4].time) +
  '" width="' +
  (X(steps[7].time) - X(steps[4].time)) +
  '" height="148" fill="#ffc08c" opacity=".085"/>' +
  geom(
    [
      [steps[0].time, 40],
      [steps[4].time, 40],
    ],
    "#ffc08c",
  ) +
  geom(
    L.accepted.map(([id, t]) => [t, id - 170000]),
    "#a6f1c3",
  ) +
  geom(
    [
      [steps[1].time, 23],
      [steps[7].time, 23],
      [steps[7].time, L.ticket.limit],
      [end, L.ticket.limit],
      [end, L.count],
    ],
    "#9acbf6",
  );
let i = 4,
  timer;
function draw(at) {
  i = at;
  const t = steps[i];
  $("scrub").value = i;
  $("scrub").setAttribute("aria-valuetext", names[i]);
  put("stage", names[i]);
  put("elapsed", sec(t.time));
  put("step", i + 1 + " of 9");
  put("note", notes[i]);
  $("prev").disabled = i === 0;
  $("next").disabled = i === 8;
  $("chart").innerHTML =
    fixed +
    '<rect x="' +
    X(t.time) +
    '" width="' +
    (600 - X(t.time)) +
    '" height="150" fill="#14211d" opacity=".85"/><path d="M' +
    X(t.time) +
    ' 0v150" stroke="white" stroke-width="1.5"/><circle cx="' +
    X(t.time) +
    '" cy="' +
    Y(t.queue) +
    '" r="4" fill="white"/>';
  put("queue", "Queue " + t.queue);
  put("source", "Primary " + (i < 4 ? "40" : "gone"));
  put("sink", "Standby " + (i ? t.standby : "—"));
  const id = Number($("payment").value),
    n = id - 170000,
    when = L.accepted[n - 1][1];
  const done = i === 8 || (i >= 7 && n <= t.standby),
    known = when <= t.time;
  put(
    "result",
    !known
      ? "Not sent"
      : done
        ? "Verified on B"
        : n <= 23 && i >= 1
          ? "Mirrored"
          : n <= 40
            ? i >= 4
              ? "Awaiting replay"
              : "On primary"
            : "Queued",
  );
  $("fields").replaceChildren();
  field("fields", "Witness", known ? "Accepted" : "Awaiting input");
  field(
    "fields",
    "Writer A",
    i >= 4 ? "Destroyed" : n <= 40 ? "Committed" : "No row",
  );
  field(
    "fields",
    "Writer B",
    n <= t.standby ? (i < 7 ? "Staged" : "Committed") : "No verified row",
  );
  const found = L.final.reads
    .concat(L.written.reads)
    .find((row) => row[0] === id);
  if (done && found) field("fields", "Invoice total", amount(found[4]));
  put(
    "proof",
    done
      ? L.final.reads.some((row) => row[0] === id)
        ? "HTTP read and ledger digest match."
        : "Full ledger digest matches the expected invoice."
      : "Acceptance and settlement are measured separately.",
  );
}
function stop() {
  clearInterval(timer);
  timer = null;
  put("play", i === 8 ? "Replay handoff" : "Play handoff");
}
$("play").onclick = () => {
  if (timer) return stop();
  draw(0);
  put("play", "Pause");
  timer = setInterval(() => {
    draw(i + 1);
    if (i === 8) stop();
  }, 1800);
};
$("next").onclick = () => {
  draw(i + 1);
  stop();
};
$("prev").onclick = () => {
  draw(i - 1);
  stop();
};
$("scrub").oninput = (e) => {
  draw(+e.target.value);
  stop();
};
$("payment").onchange = () => {
  stop();
  draw(i);
};
draw(i);
steps.forEach((t, i) => {
  const row = $("events").insertRow();
  for (const v of [names[i], sec(t.time), t.queue, i ? t.standby : "—"])
    row.insertCell().textContent = v;
});
for (const [label, value] of [
  ["New payments verified", rec.count + " / " + rec.count],
  ["Behind at removal", "17 rows"],
  ["Destruction to active", sec(rec.confirmedToActiveMs)],
  ["Duplicate inserts", L.final.duplicate],
]) {
  const d = document.createElement("dl");
  d.innerHTML = "<dt>" + label + "</dt><dd>" + value + "</dd>";
  $("numbers").append(d);
}
cases.forEach(({ race: r }, i) =>
  $("policy").add(new Option(r.policy.name, i)),
);
function select(k) {
  const { race: r, follow: f, plans } = cases[k];
  $("policy").value = k;
  put(
    "case",
    r.policy.unit +
      " cents per block. " +
      r.damaged.length +
      " invoices differed from their original fingerprints. " +
      (r.winner === null
        ? "All seven repairs were refused."
        : plans[r.winner].name + " won."),
  );
  $("lanes").replaceChildren();
  const detail = (j) => {
    const t = r.trials[j],
      p = plans[j];
    Array.from($("lanes").children).forEach((b, n) =>
      b.setAttribute("aria-pressed", String(n === j)),
    );
    put("name", t.name);
    put(
      "explain",
      t.reasons.join(" · ") ||
        "The repaired ledger and all 128 hidden payments match.",
    );
    put(
      "code",
      p.code
        ? p.code.fee + "\n" + p.code.total
        : "Original modules restarted without edits.",
    );
    put("sql", p.sql?.join("\n\n") || "No SQL applied.");
    $("stats").replaceChildren();
    field("stats", "Hidden probes", t.passed + " / 128");
    field(
      "stats",
      "Ledger",
      t.reasons.includes("Ledger mismatch") ? "Mismatch" : "Match",
    );
    field("stats", "Time from race start", sec(t.endMs));
    field("stats", "VM", t.machine.slice(-10));
  };
  r.trials.forEach((t, j) => {
    const b = document.createElement("button");
    b.textContent = t.name;
    const s = document.createElement("small");
    s.textContent = t.reasons.length
      ? "Rejected"
      : r.winner === j
        ? "Selected"
        : "Eligible";
    s.className = t.reasons.length ? "bad" : "ok";
    b.append(s);
    b.onclick = () => detail(j);
    $("lanes").append(b);
  });
  detail(r.winner ?? 3);
  put(
    "follow",
    "A separate " +
      sec(f.totalMs) +
      " run used 16 verified invoices to choose the rounding operator. " +
      (f.reasons.length
        ? "Promotion refused."
        : "All 128 fresh probes passed. Virtax activated the repaired VM."),
  );
  put("fix", f.learning.plan.code.fee + "\n" + f.learning.plan.code.total);
}
$("policy").onchange = (e) => select(+e.target.value);
$("refusal").onclick = () => {
  select(3);
  $("policy").focus();
  $("policy").scrollIntoView({ block: "center" });
};
select(1);
for (const t of R.race.eligible) field("totals", t.name, t.passes + " / 6");
field("totals", "Any eligible repair", R.race.passed + " / 6");
$("download").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(records)], { type: "application/json" }),
  );
  link.download = "last-writer-evidence.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

for (const t of R.prospective.eligible)
  field("prospective", t.name, t.passes + " / 3");
for (const [j, r] of records.validation.entries())
  $("trial").add(new Option(r.policy.unit + " cents · " + r.policy.mode, j));
function trial(k) {
  const r = records.validation[k],
    sample = r.learning.examples;
  const considered = r.learning.tried
    .map((t) => t.fee + "   ·   " + t.mismatches + " mismatches")
    .join("\n");
  put("learned", considered + "\n\n" + r.learning.plan.code.fee);
  put(
    "trialproof",
    sample.length +
      " healthy invoices used. " +
      r.trials.filter((t) => !t.reasons.length).length +
      " of 4 VMs passed both checks. Point " +
      r.point.slice(-12) +
      ".",
  );
}
$("trial").onchange = (e) => trial(+e.target.value);
trial(0);
