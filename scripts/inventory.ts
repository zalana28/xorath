import { connect } from "virtax";
import { reconcile } from "../src/virtax.ts";
const scope = process.argv[2];
if (!/^fl-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(scope))
  throw Error("Expected exact session label from Inventory scope");
const c = await connect();
try {
  for (const [kind, api] of Object.entries({
    machine: c.machine,
    point: c.point,
    disk: c.disk,
    network: c.network,
  })) {
    console.log(
      kind,
      (await api.list({ labels: { forkline: scope } })).map((r) => r.id),
    );
  }
  if (
    process.argv[3] === "--remove" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes"
  ) {
    await reconcile(c, scope);
    console.log("Inventory empty");
  }
} finally {
  await c.close();
}
