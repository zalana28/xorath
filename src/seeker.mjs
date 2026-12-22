// Only stdin carries data. No access to the case directory, network, or cluster.
import { createInterface } from "node:readline";
let lo = 500000,
  hi = 999999,
  amount = null,
  m;
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (amount === null) {
    amount = Number(line);
    if (!Number.isSafeInteger(amount) || amount === 0) process.exit(2);
  } else if (line === "DIFF") hi = m;
  else if (line === "SAME") lo = m + 1;
  else process.exit(3);
  if (lo === hi) {
    console.log("ANSWER", lo, amount);
    input.close();
    process.stdin.destroy();
    return;
  }
  m = Math.floor((lo + hi) / 2);
  console.log("Q", m);
});
