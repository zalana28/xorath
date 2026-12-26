// One optional read-only OCI base per disposable lab, never a guest disk.
import { connect } from "virtax";
import assert from "node:assert/strict";
import { baseImage, cacheScope } from "./virtax.mjs";
assert(
  process.env.FORKLINE_LAB === "isolated" &&
    process.env.FORKLINE_ALLOW_VIRTAX === "yes",
);
const c = await connect();
try {
  const disks = await c.disk.list(cacheScope);
  if (process.argv[2] === "clear") {
    for (const d of disks) {
      assert.equal(d.name, "xr91-image");
      assert.equal((await c.image.oci(d)).reference, baseImage);
      await c.disk.remove(d);
    }
    assert.equal((await c.disk.list(cacheScope)).length, 0);
  } else {
    assert.equal(disks.length, 0);
    const base = await c.image.oci(baseImage, {
      ...cacheScope,
      name: "xr91-image",
      signal: AbortSignal.timeout(240000),
    });
    console.log("image ready", base.disk);
  }
} finally {
  await c.close();
}
