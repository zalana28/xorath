import { createHash } from "node:crypto";
export const hash = (x) =>
  createHash("sha256")
    .update(typeof x === "string" ? x : JSON.stringify(x))
    .digest("hex");
export const faults = [
  "Control",
  "Memory",
  "Disk limit",
  "Disconnect",
  "Database",
  "Crash",
  "Corruption",
];
export const labels = [
  "Incumbent",
  "Decision stump",
  "Perceptron",
  "Nearest neighbor",
  "Naive Bayes",
];
export function train() {
  // Signed stock margin and historical accept/reject labels.
  const data = [
    [-9, 0],
    [-4, 0],
    [-2, 0],
    [-1, 0],
    [0, 1],
    [1, 1],
    [2, 1],
    [4, 1],
    [9, 1],
  ];
  const loss = (t) => data.filter(([x, y]) => Number(x >= t) !== y).length;
  const cut = data.map(([x]) => x).sort((a, b) => loss(a) - loss(b))[0];
  let w = 0,
    b = 0;
  for (let epoch = 0; epoch < 40; epoch++) {
    let errors = 0;
    for (const [x, y] of data) {
      const e = y - Number(w * x + b >= 0);
      w += e * x;
      b += e;
      errors += Math.abs(e);
    }
    if (!errors) break;
  }
  const gauss = [0, 1].map((label) => {
    const xs = data.filter(([, y]) => y === label).map(([x]) => x);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
    return [
      mean,
      variance,
      Math.log(xs.length / data.length) - 0.5 * Math.log(variance),
    ];
  });
  return [
    "x>0",
    "x>=" + cut,
    w + "*x+" + b + ">=0",
    "Boolean(" +
      JSON.stringify(data) +
      ".reduce((a,b)=>Math.abs(a[0]-x)<=Math.abs(b[0]-x)?a:b)[1])",
    "((s)=>s[1]>=s[0])(" +
      JSON.stringify(gauss) +
      ".map(([m,v,p])=>p-(x-m)**2/(2*v)))",
  ].map(
    (expr) =>
      "export function accept(stock,quantity){const x=stock-quantity;return " +
      expr +
      "}\n",
  );
}
export function orders(scenario) {
  return Array.from({ length: 1000 }, (_, i) =>
    i < 800
      ? 1
      : i === 800
        ? -(scenario + 1) * 13
        : 1 + ((i * 7 + scenario) % 6),
  );
}
export function execute(rows, start, stock, accept) {
  const states = [];
  for (let i = start; i < rows.length; i++) {
    const q = rows[i],
      ok = q < 0 || accept(stock, q);
    if (ok) stock -= q;
    states.push([stock, ok]);
  }
  return states;
}
export const oracle = (s) => execute(orders(s), 0, 777, (a, q) => q <= a);
export function inspect(trace, scenario) {
  const expected = oracle(scenario);
  let mismatch = 0,
    first = null;
  if (trace.length !== 1000) throw Error("Incomplete trace");
  for (const [i, e] of expected.entries()) {
    if (
      String(trace[i]) !== String(e) ||
      JSON.stringify(trace[i]) !== JSON.stringify(e)
    ) {
      mismatch++;
      first ??= i + 1;
    }
  }
  return { first, mismatch, digest: hash(trace) };
}
export function rank(results) {
  const rows = labels.map((agent, i) => {
    const group = results.filter((r) => r.agent === i);
    const mean = (k) => group.reduce((n, r) => n + r[k], 0) / group.length;
    const misses = group.reduce((n, r) => n + r.mismatch, 0);
    return {
      agent,
      i,
      misses,
      correct: group.filter((r) => !r.mismatch).length,
      total: group.length,
      ms: mean("ms"),
      cpu: mean("cpu"),
      rss: mean("rss"),
      cost: mean("cost"),
    };
  });
  return rows.sort(
    (a, b) =>
      a.misses - b.misses ||
      a.cpu - b.cpu ||
      a.ms - b.ms ||
      a.rss - b.rss ||
      a.cost - b.cost ||
      a.i - b.i,
  );
}
