import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";

const token = randomBytes(32).toString("hex");
let server;
let url;
before(async () => {
  process.env.MANAGER_API_TOKEN = token;
  const { app } = await import("../dist/app.js");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port + "/api/irrigation/optimize";
});
after(() => server && new Promise(resolve => server.close(resolve)));

const sample = { poolId: "demo", day: "2026-12-11", minimumCoverage: 0.6, availableWaterM3: 75 };
function post(body, headers = {}) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
}
const manager = { Authorization: "Bearer " + token };

for (const [water, status, quotas] of [[75, "optimal", [39, 21, 15]], [50, "infeasible_fallback", [20, 17.5, 12.5]]]) {
  test("manager draft at " + water + " cubic metres", async () => {
    const body = { ...sample, availableWaterM3: water };
    const response = await post(body, manager);
    assert.equal(response.status, 200);
    const { data, source } = await response.json();
    assert.equal(source, "synthetic");
    assert.equal(data.status, status);
    assert.equal(data.draft, true);
    assert.deepEqual(data.plots.map(p => p.allocatedM3), quotas);
    assert.deepEqual(data.farmers.map(f => f.allocatedM3), quotas);
    assert.equal(data.demandM3, 100);
    assert.equal(data.allocatedM3, water);
    for (const headers of [{}, { Authorization: "Bearer farmer", "X-Role": "manager" }]) {
      assert.equal((await post(body, headers)).status, 401);
    }
  });
}
test("validates scope, policy and server-owned inputs", async () => {
  for (const invalid of [{ day: "2026-02-30" }, { minimumCoverage: 1.1 }, { availableWaterM3: -1 }, { plots: [] }]) {
    assert.equal((await post({ ...sample, ...invalid }, manager)).status, 400);
  }
  assert.equal((await post({ ...sample, poolId: "unknown" }, manager)).status, 404);
});
