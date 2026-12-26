"use strict";
const $ = (id) => document.getElementById(id);
const { runs, stages, quote, final, commit, perf, sessions } = JSON.parse(
  $("records").textContent,
);
const incident = runs[1],
  http = incident.http;
const fmt = (cents) => "$" + (cents / 100).toFixed(2);
const elapsed = (ms) => "+" + (ms / 1000).toFixed(3) + " s";
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const source =
  "https://github.com/zalana28/xorath/blob/main/checkout/evidence/";
const site = "https://zalana28.github.io/xorath/";
const labels = ["Capture", "Collect", "Choose", "Check", "Commit"];
const story = [
  [
    "The last item is on hold.",
    "Virtax captured " +
      sessions +
      " live PostgreSQL sessions. The source VM stopped. Now interrupt the controller before it gets confirmation.",
  ],
  [
    "The snapshot survived.",
    "A new controller took over. Eight VMs can resume the same waiting clients from one Virtax Point.",
  ],
  [
    "One branch stopped.",
    "The broker restored it from the same Point. All eight results came back. Only keeping feed B matched the quote.",
  ],
  [
    "Even the winner stopped.",
    "The broker replayed the winning choice on a fresh VM. The buyer got the same price and the rival got no item.",
  ],
  [
    "The retry check passed.",
    "A retry returned the same sale inside the VM. A one-cent change was refused. The external order is still pending.",
  ],
  [
    "The order was already recorded.",
    "The controller died before confirmation. Revision " +
      commit.rev +
      " had already saved one order. The replacement read it without selling again.",
  ],
];
let step = 0,
  falling = false,
  auto = false,
  loop,
  handoff,
  focusBefore;
const marks = $("marks"),
  dialogue = document.querySelector("dialog");
function button(el, label, fn) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  el.append(b);
  return b;
}
function attr(b, attr, value) {
  if (value) b.setAttribute(attr, value);
  else b.removeAttribute(attr);
}
function inspect(title, note, data, path) {
  stop();
  focusBefore = document.activeElement;
  $("detail").textContent = title;
  $("info").textContent = note;
  $("json").textContent = JSON.stringify(data, null, 2);
  $("file").href = source + path;
  dialogue.showModal();
  $("json").scrollTop = 0;
}
$("close").onclick = () => dialogue.close();
dialogue.onclose = () => focusBefore?.focus({ preventScroll: true });
$("amount").textContent = fmt(quote);
for (const c of incident.point.slice(-12).repeat(5)) {
  const bar = document.createElement("i");
  bar.style.flexGrow = 1 + (parseInt(c, 16) % 6);
  $("barcode").append(bar);
}
stages.forEach(({ kill, recovery, ms }, i) => {
  const jump = () => {
    stop();
    setStep(i);
    crash();
  };
  const b = button(marks, labels[i], jump);
  b.setAttribute("aria-label", "Replay crash " + (i + 1) + " · " + labels[i]);
  b.title = "SIGKILL " + elapsed(ms);
  const row = button($("history"), "", jump);
  row.innerHTML =
    "<strong>" +
    (i + 1) +
    " · " +
    labels[i] +
    "</strong><code>" +
    elapsed(ms) +
    "</code><code>Epoch " +
    kill.epoch +
    " → " +
    recovery.epoch +
    "</code><code>Revision " +
    kill.rev +
    " → " +
    recovery.rev +
    "</code>";
});
function trace() {
  let s = '<path stroke="#587c72" stroke-dasharray="4 6" d="M0 87H800"/>';
  for (let i = 0; i < 5; i++) {
    const x = i * 160,
      active = i < step,
      down = active && i === step - 1 && falling;
    const color = down
      ? "#ff9783"
      : active || i === step
        ? "#9deecb"
        : "#456a61";
    const amp = [1, 0.78, 0.95, 0.76, 1][i];
    const d =
      "M" +
      x +
      " 87h16l9 -9 9 19 12 -" +
      (10 + 52 * amp) +
      " 12 " +
      95 * amp +
      " 11 -" +
      43 * amp +
      "h4";
    s +=
      '<path stroke="' +
      color +
      '" stroke-width="' +
      (active || i === step ? 3 : 2) +
      '" d="' +
      d +
      '"/>';
    s +=
      '<path stroke="' +
      color +
      '" stroke-width="' +
      (active ? 3 : 2) +
      '" d="M' +
      (x + 93) +
      " 87" +
      (down ? "H" + (x + 160) : "h9l7 -12 8 25 9 -13h34") +
      '"/>';
    s +=
      '<path stroke="' +
      (active ? "#f98f7b" : "#45635d") +
      '" stroke-width="1" stroke-dasharray="3 6" d="M' +
      (x + 82) +
      ' 4V168"/>';
    s +=
      '<g transform="translate(' +
      (x + 82) +
      ' 87)"><circle r="' +
      (down ? 21 : 13) +
      '" fill="' +
      (active ? "#ff9783" : "#0b211d") +
      '" stroke="' +
      (active || i === step ? "#ff9783" : "#6c8e83") +
      '" stroke-width="1.5"/><path stroke="' +
      (active ? "#311c1a" : i === step ? "#ff9783" : "#779b90") +
      '" stroke-width="2.3" d="M-4 -5L4 5 M-4 5L4 -5"/></g>';
    if (active)
      s +=
        '<text text-anchor="middle" x="' +
        (x + 82) +
        '" y="27" font-family="Fig" font-size="17" font-weight="750" fill="#ffb2a0">KILL ' +
        (i + 1) +
        "</text>";
  }
  $("trace").innerHTML = s;
}
function response(k) {
  const { status, body } = http[k];
  const result = {
    first: "Created",
    retry: "Same order",
    conflict: "Amount conflict",
    rival: "Item unavailable",
  }[k];
  $("answer").textContent =
    "HTTP " +
    status +
    " · " +
    result +
    " · " +
    (body.writer ? "Writer …" + body.writer.slice(-6) : body.reason) +
    " · 1 order";
  [...$("retryTools").children].forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.op === k)),
  );
  $("slip").textContent =
    "HTTP " + status + " · " + result + ". One order, no units left.";
}
for (const [k, t] of [
  ["first", "First response"],
  ["retry", "Retry $76.06"],
  ["conflict", "Try $76.07"],
  ["rival", "Rival buyer"],
]) {
  button($("retryTools"), t, () => response(k)).dataset.op = k;
}
function render() {
  const e = stages[Math.max(0, step - 1)],
    sold = step === 5,
    done = sold && !falling;
  const epoch = step
    ? (falling ? e.kill : e.recovery).epoch
    : stages[0].kill.epoch;
  $("health").textContent = (falling ? "SIGKILL" : "Epoch") + " " + epoch;
  $("health").className = falling ? "down" : "";
  $("counter").textContent = step + " / 5 crashes";
  $("beat").textContent = falling
    ? "Crash " + step + " · " + labels[step - 1]
    : story[step][0];
  $("story").textContent = falling
    ? "SIGKILL stopped the controller at revision " +
      e.kill.rev +
      ". The broker and journal are still running."
    : story[step][1];
  $("clock").textContent = step ? elapsed(e.ms) : "Before crash 1";
  $("orders").textContent = sold ? "1" : "0";
  $("units").textContent = sold ? "0" : "1";
  $("writer").textContent = sold ? "…" + final.writer.slice(-6) : "Unassigned";
  $("state").textContent = sold ? "Recorded" : "Pending";
  document.querySelector(".ticket").classList.toggle("paid", sold);
  $("slip").textContent = sold
    ? "Revision " + commit.rev + " · Order recorded."
    : "Buyer is waiting. No external order has been written.";
  $("conclusion").hidden = !done;
  if (done) response("first");
  $("kill").classList.toggle("done", done);
  $("kill").setAttribute("aria-disabled", String(falling));
  $("kill").querySelector("span").textContent = done
    ? "Test the retry"
    : falling
      ? "Taking over…"
      : "Kill controller";
  $("kill")
    .querySelector("use")
    .setAttribute("href", done ? "#again" : "#power");
  $("play").querySelector("span").textContent = auto
    ? "Pause"
    : step === 5
      ? "Replay all"
      : step
        ? "Play rest"
        : "Play all five";
  $("play")
    .querySelector("use")
    .setAttribute("href", auto ? "#pause" : "#triangle");
  for (const parent of [marks, $("history")])
    [...parent.children].forEach((b, i) => {
      b.classList.toggle("past", i < step);
      attr(b, "aria-current", step === i + 1 ? "step" : null);
    });
  trace();
}
function stop() {
  clearTimeout(loop);
  auto = false;
  if (step < 5 || falling) render();
}
function setStep(n) {
  clearTimeout(handoff);
  step = n;
  falling = false;
  render();
}
function crash() {
  if (falling || step >= 5) return;
  step++;
  falling = true;
  render();
  if (!reduce.matches)
    $("health").animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 230 });
  handoff = setTimeout(
    () => {
      falling = false;
      if (step === 5) auto = false;
      render();
      if (!reduce.matches)
        document.querySelector(".narrative").animate(
          [
            { opacity: 0.5, transform: "translateY(5px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 260 },
        );
      if (auto) loop = setTimeout(crash, 3350);
    },
    reduce.matches ? 0 : 850,
  );
}
$("kill").onclick = () => {
  if (falling) return;
  stop();
  if (step === 5) {
    response("retry");
    $("retryTools").children[1].focus({ preventScroll: true });
    $("conclusion").scrollIntoView({
      behavior: reduce.matches ? "instant" : "smooth",
      block: "nearest",
    });
  } else crash();
};
$("reset").onclick = () => {
  stop();
  setStep(0);
};
$("play").onclick = () => {
  if (auto) return stop();
  if (step === 5 && !falling) setStep(0);
  auto = true;
  render();
  if (!falling) crash();
};
$("raw").onclick = () => {
  const e = stages[Math.max(0, step - 1)];
  inspect(
    "Crash " + (step || 1) + " · " + labels[Math.max(0, step - 1)],
    "SIGKILL at " +
      elapsed(e.ms) +
      ". Takeover was logged " +
      (e.recovery.at - e.kill.at) +
      " ms later. This interval measures journal events only.",
    {
      signal: e.kill,
      takeover: e.recovery,
      ...(step === 5 ? { commit, http } : {}),
    },
    "qprod2/events.jsonl",
  );
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && auto) stop();
});
let selected = 1,
  mask = 7,
  reveal = false;
const names = ["None", "A", "B", "A + B", "Coupon", "A + C", "B + C", "All"];
const messages = {
  sold: "One match. The reservation was current, so the broker recorded one order.",
  impossible: "No price matched the quote. The broker declined the request.",
  ambiguous: "Two branches matched. The broker declined to pick a winner.",
  drift:
    "One match, but the price changed and returned. Revision 41 was stale at 43. No order was published.",
};
runs.forEach((r, i) => {
  button($("cases"), "Case " + (i + 1), () => select(i));
  if (r.reason !== "sold") {
    const a = document.createElement("a");
    a.href = "#lab/" + (i + 1);
    a.innerHTML =
      "<span>Case " +
      (i + 1) +
      "</span><span>" +
      {
        impossible: "No match",
        ambiguous: "Two matches",
        drift: "Price changed twice",
      }[r.reason] +
      " ↗</span>";
    $("outcomes").append(a);
  }
});
function select(i) {
  selected = i;
  mask = 7;
  reveal = false;
  history.replaceState(null, "", "#lab/" + (i + 1));
  lab();
}
for (let i = 0; i < 3; i++)
  button($("toggles"), "", () => {
    mask ^= 1 << i;
    lab();
  });
for (let i = 0; i < 8; i++)
  button($("branches"), "", () => {
    mask = i;
    lab();
  });
$("reveal").onclick = () => {
  reveal = !reveal;
  if (reveal && runs[selected].pick !== null) mask = runs[selected].pick;
  lab();
};
function lab() {
  const r = runs[selected],
    i = r.order.indexOf(mask),
    price = r.prices[mask],
    diff = price - quote;
  [...$("cases").children].forEach((b, k) =>
    b.setAttribute("aria-pressed", String(k === selected)),
  );
  $("labTitle").textContent = "Case " + (selected + 1) + " · Keep discounts";
  [...$("toggles").children].forEach((b, k) => {
    const on = !!(mask & (1 << k));
    b.setAttribute("aria-pressed", String(on));
    b.innerHTML =
      ["Feed A", "Feed B", "Coupon C"][k] +
      "<small>" +
      (on ? "Kept" : "Canceled") +
      (reveal ? " · " + r.offers[k] + "¢" : "") +
      "</small>";
  });
  [...$("branches").children].forEach((b, k) => {
    b.setAttribute("aria-pressed", String(k === mask));
    const ok = r.choice.ok[r.order.indexOf(k)];
    b.classList.toggle("match", ok && reveal);
    b.innerHTML =
      fmt(r.prices[k]) +
      "<small>" +
      (ok && reveal ? "✓ " : "") +
      names[k] +
      "</small>";
  });
  $("vm").textContent = "VM " + i + " · " + names[mask];
  $("price").textContent = fmt(price);
  $("difference").textContent =
    diff === 0
      ? "Quoted price matches"
      : Math.abs(diff) + "¢ " + (diff > 0 ? "above" : "below") + " the quote";
  $("branchFacts").innerHTML =
    "<div><dt>Buyer</dt><dd>1 item</dd></div><div><dt>Rival</dt><dd>Sold out</dd></div><div><dt>Ranked products</dt><dd>20,000</dd></div>";
  $("reveal").textContent = reveal ? "Hide decision" : "Show decision";
  $("decision").textContent = reveal
    ? messages[r.reason]
    : "This is a branch receipt. Only the broker can publish the final order.";
}
$("probe").onclick = () => {
  const r = runs[selected],
    i = r.order.indexOf(mask),
    file = r.mode === "drill" && i === 0 ? "retry" : "vm" + i;
  inspect(
    "VM " + i + " · Case " + (selected + 1),
    "Recorded branch, before publication. The file includes buyer, rival and SQL ledger.",
    {
      kept: names[mask],
      buyerCents: r.prices[mask],
      point: r.point,
      matchingPrice: r.choice.ok[i],
      ...(reveal ? { selection: r.choice, http: r.http } : {}),
    },
    r.run + "/" + file + ".txt",
  );
};
function chart(n) {
  const rows = perf[n];
  for (const b of document.querySelectorAll(".sizes button"))
    b.setAttribute("aria-pressed", String(b.dataset.n === n));
  $("chart").innerHTML = Object.entries(rows)
    .map(
      ([k, v]) =>
        '<div><span class="split"><strong>' +
        { resume: "Virtax Point", binary: "Cold binary", sql: "Cold SQL" }[k] +
        "</strong><span>" +
        v.median.toFixed(2) +
        ' s</span></span><i style="width:' +
        (100 * v.median) / rows.sql.median +
        '%"></i></div>',
    )
    .join("");
  $("speed").textContent =
    "Median paired speedup with Virtax was " +
    rows.sql.ratio.toFixed(2) +
    "× over SQL and " +
    rows.binary.ratio.toFixed(2) +
    "× over binary restore.";
}
document
  .querySelectorAll(".sizes button")
  .forEach((b) => (b.onclick = () => chart(b.dataset.n)));
function route() {
  const [tab, arg] = location.hash.slice(1).split("/");
  if (["prices", "migration", "compare"].includes(tab)) {
    location.replace(site + "postgres/#" + tab);
    return;
  }
  const name = ["lab", "evidence"].includes(tab) ? tab : "replay";
  stop();
  clearTimeout(handoff);
  falling = false;
  for (const section of document.querySelectorAll("main section"))
    section.hidden = section.id !== name;
  for (const link of document.querySelectorAll("nav a"))
    attr(link, "aria-current", link.hash === "#" + name ? "page" : null);
  if (name === "lab") {
    if (/^[1-8]$/.test(arg)) {
      selected = Number(arg) - 1;
      mask = 7;
      reveal = true;
      if (runs[selected].pick !== null) mask = runs[selected].pick;
    }
    lab();
  } else if (name === "replay") {
    if (/^[1-5]$/.test(arg)) {
      setStep(Number(arg) - 1);
      crash();
    } else setStep(0);
  } else chart("300000");
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
route();
