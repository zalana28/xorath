import { digest } from "../immortal/policy.mjs";
export function redraw(nonce, exclude) {
  const amounts = new Set(exclude.map((row) => row[1])),
    out = [];
  for (let i = 0; out.length < 128; i++) {
    const hash = digest(nonce + "-" + i);
    const a = (parseInt(hash.slice(0, 8), 16) % 9999999) + 1;
    if (amounts.has(a)) continue;
    amounts.add(a);
    out.push([
      610001 + out.length,
      a,
      parseInt(hash.slice(8, 16), 16) % Math.min(a + 1, 407),
    ]);
  }
  return out;
}
