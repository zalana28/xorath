export const roles = ["H", "D", "J", "R"] as const;
type Event = {
  what: string;
  stage?: string;
  hook?: string;
  machine?: string;
  point?: string;
  from?: string;
  readyMs?: number;
  disk?: string;
  network?: string;
};
// The challenge runner opens H, D, J, R serially. The earlier P0 restore
// prepares P50 and must never advance this counter.
export function receipts(events: Event[]) {
  let point: string | undefined;
  const hooked = new Set<string>(),
    seen = new Set<string>();
  const forks: Event[] = [];
  for (const event of events) {
    if (event.what === "Point ready" && event.stage === "P50" && !point)
      point = event.point;
    if (!point || !event.machine) continue;
    if (
      event.what === "Guest hook confirmed" &&
      event.stage === "P50" &&
      event.hook === "after-start-from-point"
    )
      hooked.add(event.machine);
    if (
      event.what !== "Fork ready" ||
      event.from !== point ||
      seen.has(event.machine)
    )
      continue;
    if (
      !hooked.has(event.machine) ||
      !event.disk ||
      !event.network ||
      !(Number(event.readyMs) > 0) ||
      forks.length >= roles.length
    )
      return { point, forks, invalid: true };
    seen.add(event.machine);
    forks.push(event);
  }
  return { point, forks, invalid: false };
}
