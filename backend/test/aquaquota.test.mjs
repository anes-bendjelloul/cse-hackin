import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

test("stored AquaQuota lifecycle", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "aquaquota-"));
  const manager = randomBytes(32).toString("hex");
  process.env.AQUAQUOTA_DB_PATH = join(folder, "test.sqlite");
  process.env.MANAGER_API_TOKEN = manager;
  process.env.AQUAQUOTA_SEED_DEMO = "false";
  const legacy = new DatabaseSync(process.env.AQUAQUOTA_DB_PATH);
  legacy.exec(
    "CREATE TABLE drafts(id TEXT PRIMARY KEY,pool TEXT,day TEXT,inputs TEXT,plan TEXT,published TEXT,emergency_approved INTEGER DEFAULT 0)",
  );
  const legacyPlan = {
    poolId: "legacy",
    day: "2026-12-11",
    status: "optimal",
    farmers: [{ farmerId: "legacy-farmer", allocatedM3: 12 }],
    plots: [
      {
        plotId: "legacy-plot",
        farmerId: "legacy-farmer",
        crop: "wheat",
        allocatedM3: 12,
      },
    ],
  };
  const insertLegacy = legacy.prepare(
    "INSERT INTO drafts VALUES (?,?,?,?,?,?,0)",
  );
  insertLegacy.run(
    "old-published",
    "legacy",
    "2026-12-11",
    "[]",
    JSON.stringify(legacyPlan),
    "2026-12-11T10:00:00Z",
  );
  insertLegacy.run(
    "old-pending",
    "legacy",
    "2026-12-11",
    "[]",
    JSON.stringify(legacyPlan),
    null,
  );
  legacy.close();
  const { app } = await import("../dist/app.js");
  const { db } = await import("../dist/services/aquaDatabase.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/irrigation";
  async function call(method, path, body, token = manager, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(
      response.status,
      expected,
      method + " " + path + " " + JSON.stringify(result),
    );
    return result?.data;
  }
  const day = "2026-12-12";
  let pool, farmer, plotId, draftId;
  try {
    await t.test(
      "migration preserves published quotas and rejects legacy pending drafts",
      async () => {
        const { getFarmerQuota, publishDraft } =
          await import("../dist/services/quotaStore.js");
        assert.equal(
          getFarmerQuota("legacy-farmer", "legacy", "2026-12-11").allocatedM3,
          12,
        );
        assert.throws(
          () => publishDraft("old-pending", false, () => []),
          /stale/,
        );
      },
    );
    await t.test(
      "register, load demand, save policy and review draft",
      async () => {
        pool = (
          await call("POST", "/pools", { name: "Resource area" }, manager, 201)
        ).poolId;
        farmer = await call(
          "POST",
          `/pools/${pool}/users`,
          { name: "Farmer A", role: "farmer" },
          manager,
          201,
        );
        const manager2 = await call(
          "POST",
          `/pools/${pool}/users`,
          { name: "Manager B", role: "manager" },
          manager,
          201,
        );
        const otherPool = (
          await call(
            "POST",
            "/pools",
            { name: "Other pool" },
            manager2.token,
            201,
          )
        ).poolId;
        await call("GET", `/pools/${otherPool}/plots`, undefined, manager, 403);
        plotId = (
          await call(
            "POST",
            `/pools/${pool}/plots`,
            { crop: "tomato", areaHa: 0.8, efficiency: 0.8 },
            farmer.token,
            201,
          )
        ).plotId;
        await call(
          "GET",
          `/pools/${pool}/demand/${day}`,
          undefined,
          manager,
          422,
        );
        await call("PUT", `/plots/${plotId}/demand/${day}`, {
          cropCoefficient: 1,
          referenceEtMm: 4,
          effectiveRainMm: 0,
          source: "synthetic",
          assumptions: "Test inputs",
        });
        const demand = await call("GET", `/pools/${pool}/demand/${day}`);
        assert.equal(demand.demandM3, 40);
        assert.equal(demand.farmers[0].demandM3, 40);
        await call("POST", "/optimize", { poolId: pool, day }, manager, 422);
        await call("PUT", `/pools/${pool}/policies/${day}`, {
          availableWaterM3: 30,
          minimumCoverage: 0.6,
          priorities: { [plotId]: 3 },
        });
        const draft = await call("POST", "/optimize", { poolId: pool, day });
        draftId = draft.draftId;
        assert.equal(draft.allocatedM3, 30);
        const review = await call("GET", "/drafts/" + draftId);
        assert.equal(review.createdBy, "manager");
        assert.equal(review.inputs[0].source, "synthetic");
        assert.equal(
          (await call("GET", `/drafts?poolId=${pool}&day=${day}`)).length,
          1,
        );
      },
    );
    await t.test("ownership and role boundaries", async () => {
      const other = await call(
        "POST",
        `/pools/${pool}/users`,
        { name: "Farmer B", role: "farmer" },
        manager,
        201,
      );
      await call(
        "PUT",
        `/plots/${plotId}`,
        { crop: "wheat", areaHa: 1, efficiency: 1 },
        other.token,
        403,
      );
      assert.equal(
        (await call("GET", `/pools/${pool}/plots`, undefined, other.token))
          .length,
        0,
      );
      await call(
        "POST",
        `/pools/${pool}/plots`,
        { crop: "wheat", areaHa: 1, efficiency: 1, farmerId: farmer.id },
        other.token,
        403,
      );
      await call(
        "POST",
        `/pools/${pool}/users`,
        { name: "Attack", role: "manager" },
        other.token,
        401,
      );
      await call(
        "PUT",
        `/pools/${pool}/policies/${day}`,
        {},
        farmer.token,
        401,
      );
      await call(
        "PUT",
        `/plots/${plotId}/demand/${day}`,
        {},
        farmer.token,
        401,
      );
      await call("GET", "/drafts/" + draftId, undefined, farmer.token, 401);
    });
    await t.test(
      "policy and changed-back plot revisions invalidate drafts",
      async () => {
        await call("PUT", `/pools/${pool}/policies/${day}`, {
          availableWaterM3: 32,
          minimumCoverage: 0.6,
          priorities: { [plotId]: 3 },
        });
        await call("POST", `/drafts/${draftId}/publish`, {}, manager, 409);
        draftId = (await call("POST", "/optimize", { poolId: pool, day }))
          .draftId;
        await call(
          "PUT",
          `/plots/${plotId}`,
          { crop: "tomato", areaHa: 1, efficiency: 0.8 },
          farmer.token,
        );
        await call(
          "PUT",
          `/plots/${plotId}`,
          { crop: "tomato", areaHa: 0.8, efficiency: 0.8 },
          farmer.token,
        );
        await call("POST", `/drafts/${draftId}/publish`, {}, manager, 409);
        draftId = (await call("POST", "/optimize", { poolId: pool, day }))
          .draftId;
      },
    );
    await t.test(
      "concurrent publication is idempotent and records one audit event",
      async () => {
        const results = await Promise.all(
          Array.from({ length: 5 }, () =>
            call("POST", `/drafts/${draftId}/publish`, {}),
          ),
        );
        results.forEach((result) => assert.deepEqual(result, results[0]));
        assert.equal(
          (
            await call(
              "GET",
              `/quotas/me?poolId=${pool}&day=${day}`,
              undefined,
              farmer.token,
            )
          ).allocatedM3,
          32,
        );
        assert.equal(
          (await call("GET", `/pools/${pool}/publications/${day}`)).plan
            .allocatedM3,
          32,
        );
        const events = await call("GET", `/pools/${pool}/audit`);
        assert.equal(
          events.filter((event) => event.action === "draft.published").length,
          1,
        );
      },
    );
    await t.test("credential rotation, revocation and recovery", async () => {
      const old = farmer.token;
      farmer.token = (await call("POST", "/credentials/rotate", {}, old)).token;
      await call("GET", "/me", undefined, old, 401);
      assert.equal(
        (await call("GET", "/me", undefined, farmer.token)).id,
        farmer.id,
      );
      await call("POST", "/credentials/revoke", {}, farmer.token, 204);
      await call("GET", "/me", undefined, farmer.token, 401);
      farmer.token = (
        await call("POST", `/pools/${pool}/users/${farmer.id}/credential`, {})
      ).token;
    });
    await t.test(
      "published quotas and identity survive another process",
      async () => {
        const child = spawn(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `
        import assert from 'node:assert/strict';
        import {getFarmerQuota} from './dist/services/quotaStore.js';
        import {db,tokenHash} from './dist/services/aquaDatabase.js';
        assert.equal(getFarmerQuota(process.env.TEST_FARMER,process.env.TEST_POOL,'2026-12-12').allocatedM3,32);
        assert.ok(db.prepare('SELECT id FROM users WHERE token_hash=?').get(tokenHash(process.env.TEST_TOKEN)));
        db.close();`,
          ],
          {
            cwd: new URL("../", import.meta.url),
            env: {
              ...process.env,
              TEST_FARMER: farmer.id,
              TEST_POOL: pool,
              TEST_TOKEN: farmer.token,
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        let errors = "";
        child.stderr.on("data", (data) => (errors += data));
        assert.equal((await once(child, "exit"))[0], 0, errors);
      },
    );
    await t.test(
      "membership removal blocks lookup and deactivates plots",
      async () => {
        await call(
          "POST",
          `/pools/${pool}/users/${farmer.id}/revoke`,
          {},
          manager,
          204,
        );
        await call(
          "GET",
          `/quotas/me?poolId=${pool}&day=${day}`,
          undefined,
          farmer.token,
          403,
        );
        await call(
          "GET",
          `/pools/${pool}/demand/${day}`,
          undefined,
          manager,
          404,
        );
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
