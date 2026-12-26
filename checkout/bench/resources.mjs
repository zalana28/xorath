// Linux controller-wide counters include guest vCPUs. Keep the raw deltas.
import { readFileSync } from "node:fs";
const counters = () => readFileSync("/proc/stat","utf8").split("\n")[0]
  .trim().split(/\s+/).slice(1,9).map(Number);
function memory() {
  const s = readFileSync("/proc/meminfo","utf8");
  const kib = name => Number(s.match(new RegExp("^"+name+":\\s+(\\d+)", "m"))[1]);
  return kib("MemTotal") - kib("MemAvailable");
}
export function measure() {
  const start = counters(), initialKiB = memory();
  let peakKiB = initialKiB, samples = 1;
  const sample = () => { samples++; peakKiB = Math.max(peakKiB,memory()); };
  const timer = setInterval(sample,250).unref();
  return () => {
    clearInterval(timer);
    sample();
    const ticks = counters().map((n,i) => n-start[i]);
    return { ticks, initialKiB, peakKiB, samples };
  };
}
