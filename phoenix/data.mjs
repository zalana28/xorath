import { createHash } from "node:crypto";
export const BASE = 100000,
  MORE = 10000;
export const input = (id, seed) => [
  id,
  100 + ((id * 739 + seed * 233) % 99800),
  (id + seed) % 37,
];
export function fingerprint(rows) {
  const h = createHash("sha256"),
    b = Buffer.alloc(20);
  for (const row of rows) {
    for (let i = 0; i < 5; i++) b.writeUInt32LE(row[i], 4 * i);
    h.update(b);
  }
  return h.digest("hex");
}
export function oracle(seed, count) {
  function* all() {
    for (let i = 1; i <= count; i++) {
      const [id, a, r] = input(i, seed);
      const f = Math.trunc((a + 99) / 100);
      yield [id, a, r, f, a + f - r];
    }
  }
  return fingerprint(all());
}
