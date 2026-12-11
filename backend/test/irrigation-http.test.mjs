import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";

const token = randomBytes(32).toString("hex");
const f01 = randomBytes(32).toString("hex");
const f02 = randomBytes(32).toString("hex");
let server;
let url;
before(async () => {
  process.env.AQUAQUOTA_DB_PATH = ":memory:";
  process.env.F01_API_TOKEN = f01;
  process.env.F02_API_TOKEN = f02;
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

test("manager publishes once and each farmer sees only their assigned plots", async () => {
  const base = url.slice(0, -"/optimize".length);
  async function draft(water) {
    const response = await post({ ...sample, availableWaterM3: water }, manager);
    assert.equal(response.status, 200);
    return (await response.json()).data.draftId;
  }
  function publish(id, body = {}, headers = manager) {
    return fetch(base + "/drafts/" + id + "/publish", { method: "POST",
      headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  function lookup(secret, extra = "") {
    return fetch(base + "/quotas/me?poolId=demo&day=2026-12-11" + extra,
      { headers: { Authorization: "Bearer " + secret } });
  }
  const id = await draft(75);
  assert.equal((await (await lookup(f01)).json()).data, null);
  assert.equal((await publish(id, {}, { Authorization: "Bearer " + f01 })).status, 401);
  assert.equal((await lookup(token)).status, 401);
  const first = await publish(id);
  assert.equal(first.status, 200);
  const receipt = await first.json();
  assert.deepEqual(await (await publish(id)).json(), receipt);
  const personal = (await (await lookup(f01)).json()).data;
  assert.deepEqual(personal.plots, [{ plotId: "P01", crop: "tomato", allocatedM3: 39 }]);
  assert.equal(personal.allocatedM3, 39);
  assert.equal((await (await lookup(f02)).json()).data.allocatedM3, 21);
  assert.equal((await lookup(f01, "&farmerId=F02")).status, 400);

  const superseded = await draft(60);
  const emergency = await draft(50);
  assert.equal((await publish(superseded)).status, 409);
  assert.equal((await publish(emergency)).status, 409);
  assert.equal((await (await lookup(f01)).json()).data.draftId, id);
  assert.equal((await (await publish(emergency, { approveEmergency: true })).json()).data.emergencyApproved, true);
  await publish(id);
  const revised = (await (await lookup(f01)).json()).data;
  assert.equal(revised.draftId, emergency);
  assert.equal(revised.allocatedM3, 20);

  const { publishDraft } = await import("../dist/services/quotaStore.js");
  const { eligiblePlots } = await import("../dist/services/irrigationService.js");
  const pending = await draft(75);
  assert.throws(() => publishDraft(pending, false, (pool, day) =>
    eligiblePlots(pool, day).map(plot => ({ ...plot, efficiency: 1 }))), /stale/);
});
