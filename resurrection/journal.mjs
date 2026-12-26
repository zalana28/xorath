// Each revision comparison and update is a single etcd transaction.
import assert from "node:assert/strict";
const enc = (text) => Buffer.from(text).toString("base64");
export function journal(run) {
  assert.match(run, /^xr9-[a-f0-9-]{36}$/);
  const key = enc("/xorath9/" + run);
  const port = Number(process.env.XR_ETCD_PORT || 12379);
  assert(Number.isInteger(port) && port > 0 && port < 65536);
  async function request(path, body) {
    const res = await fetch("http://127.0.0.1:" + port + "/v3/kv/" + path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    assert(res.ok, "etcd unavailable");
    const data = await res.json();
    assert(!data.error, "etcd rejected request");
    return data;
  }
  async function read() {
    const { kvs } = await request("range", { key, serializable: false });
    const row = kvs?.[0];
    return row
      ? {
          rev: row.mod_revision,
          state: JSON.parse(Buffer.from(row.value, "base64")),
        }
      : { rev: "0", state: null };
  }
  async function replace(rev, state) {
    const result = await request("txn", {
      compare: [{ key, target: "MOD", result: "EQUAL", mod_revision: rev }],
      success: [{ request_put: { key, value: enc(JSON.stringify(state)) } }],
      failure: [],
    });
    assert(result.succeeded, "journal revision changed");
    return { rev: result.header.revision, state };
  }
  return { read, replace };
}
