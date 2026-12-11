import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";

test("crop assessment and explicit selection workflow", async (t) => {
  const manager = randomBytes(32).toString("hex");
  const farmer = randomBytes(32).toString("hex");
  const other = randomBytes(32).toString("hex");
  process.env.MANAGER_API_TOKEN = manager;
  process.env.F01_API_TOKEN = farmer;
  process.env.F02_API_TOKEN = other;
  process.env.AQUAQUOTA_DB_PATH = ":memory:";
  process.env.AQUAQUOTA_SEED_DEMO = "true";
  const { app } = await import("../dist/app.js");
  const { db } = await import("../dist/services/aquaDatabase.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  async function call(method, path, body, token = farmer, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result.data;
  }
  const input = {
    plotId: "P01",
    plantingDate: "2027-02-01",
    assessmentEnd: "2027-08-01",
    climate: {
      periodStart: "2027-02-01",
      periodEnd: "2027-08-01",
      meanTemperatureC: 19,
      source: "Synthetic planning climate",
    },
  };
  const conditions = {
    region: "Demo region",
    soilPh: 6,
    drainage: "well_drained",
    observedAt: "2026-12-11",
    source: "Synthetic soil",
    assumptions: "Illustrative data",
    plantingWindows: ["tomato", "potato", "wheat"].map((cropId) => ({
      cropId,
      start: "2027-01-01",
      end: "2027-03-01",
      source: "Synthetic local calendar",
    })),
  };
  const volume = {
    periodStart: input.plantingDate,
    periodEnd: input.assessmentEnd,
    volumeM3: 1000,
    scope: "plot",
    boundary: "gross_irrigation",
    source: "Planning estimate",
  };
  let assessment;
  try {
    await t.test(
      "missing inputs have no score, legacy ambiguous water request is rejected",
      async () => {
        const result = await call("POST", "/crops/recommend", input);
        assert.ok(
          result.candidates.every(
            (c) =>
              c.status === "insufficient_data" && c.suitabilityScore === null,
          ),
        );
        await call(
          "POST",
          "/crops/recommend",
          { region: "Biskra", soilType: "sandy", availableWaterM3: 1000 },
          farmer,
          400,
        );
        await call("POST", "/crops/recommend", input, other, 403);
      },
    );
    await t.test(
      "assessment is deterministic, explainable and leaves cultivated crop unchanged",
      async () => {
        await call("PUT", "/crops/plots/P01/conditions", conditions);
        assessment = await call("POST", "/crops/recommend", input);
        const repeat = await call("POST", "/crops/recommend", input);
        assert.deepEqual(assessment.candidates, repeat.candidates);
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "tomato",
        );
        assert.ok(
          assessment.candidates.every((c) => c.water.status === "unassessed"),
        );
        assert.equal(
          assessment.candidates.find((c) => c.cropId === "tomato")
            .suitabilityScore,
          100,
        );
        assert.equal(
          assessment.candidates.find((c) => c.cropId === "tomato").status,
          "conditional",
        );
        const saved = await call(
          "GET",
          "/crops/assessments/" + assessment.assessmentId,
        );
        assert.equal(saved.snapshot.plot.area, 0.8);
        assert.ok(saved.snapshot.conditions.revision);
        await call(
          "GET",
          "/crops/assessments/" + assessment.assessmentId,
          undefined,
          other,
          403,
        );
      },
    );
    await t.test(
      "only matched plot gross volumes yield water coverage",
      async () => {
        const result = await call("POST", "/crops/recommend", {
          ...input,
          waterAvailability: volume,
          waterDemandEstimates: [
            { ...volume, cropId: "tomato", volumeM3: 3000 },
          ],
        });
        assert.equal(
          result.candidates.find((c) => c.cropId === "tomato").water.coverage,
          1 / 3,
        );
        const mismatch = await call("POST", "/crops/recommend", {
          ...input,
          waterAvailability: { ...volume, periodEnd: "2027-02-02" },
          waterDemandEstimates: [
            { ...volume, cropId: "tomato", volumeM3: 3000 },
          ],
        });
        assert.equal(
          mismatch.candidates.find((c) => c.cropId === "tomato").water.status,
          "unassessed",
        );
        await call(
          "POST",
          "/crops/recommend",
          { ...input, waterAvailability: { ...volume, scope: "pool" } },
          farmer,
          400,
        );
        const zero = await call("POST", "/crops/recommend", {
          ...input,
          waterAvailability: volume,
          waterDemandEstimates: [{ ...volume, cropId: "tomato", volumeM3: 0 }],
        });
        assert.equal(
          zero.candidates.find((c) => c.cropId === "tomato").water.coverage,
          null,
        );
        assert.equal(
          zero.candidates.find((c) => c.cropId === "tomato").water.status,
          "no_irrigation_demand",
        );
      },
    );
    await t.test(
      "calendar failures prevent selection and missing climate prevents scoring",
      async () => {
        const result = await call("POST", "/crops/recommend", {
          ...input,
          plantingDate: "2027-04-01",
        });
        assert.ok(result.candidates.every((c) => c.status === "unsuitable"));
        await call(
          "POST",
          "/crops/assessments/" + result.assessmentId + "/select",
          { cropId: "tomato", acknowledgeLimitations: true },
          farmer,
          409,
        );
        const missing = await call("POST", "/crops/recommend", {
          ...input,
          climate: undefined,
        });
        assert.ok(missing.candidates.every((c) => c.suitabilityScore === null));
      },
    );
    await t.test(
      "changed site data invalidates saved recommendation",
      async () => {
        await call("PUT", "/crops/plots/P01/conditions", {
          ...conditions,
          soilPh: 6.5,
        });
        await call(
          "POST",
          "/crops/assessments/" + assessment.assessmentId + "/select",
          { cropId: "wheat", acknowledgeLimitations: true },
          farmer,
          409,
        );
      },
    );
    await t.test(
      "owner selection plans a crop while preserving current irrigation",
      async () => {
        const draft = await call(
          "POST",
          "/irrigation/optimize",
          { poolId: "demo", day: "2026-12-11" },
          manager,
        );
        assessment = await call("POST", "/crops/recommend", input);
        const path =
          "/crops/assessments/" + assessment.assessmentId + "/select";
        await call(
          "POST",
          path,
          { cropId: "wheat", acknowledgeLimitations: true },
          manager,
          403,
        );
        await call("POST", path, { cropId: "wheat" }, farmer, 409);
        const receipt = await call("POST", path, {
          cropId: "wheat",
          acknowledgeLimitations: true,
        });
        assert.deepEqual(
          await call("POST", path, {
            cropId: "wheat",
            acknowledgeLimitations: true,
          }),
          receipt,
        );
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "tomato",
        );
        assert.equal(
          db
            .prepare(
              "SELECT count(*) AS total FROM daily_inputs WHERE plot_id='P01'",
            )
            .get().total,
          1,
        );
        assert.equal(receipt.status, "planned");
        assert.equal(await call("GET", "/crops/plots/P01/planting"), null);
        await call(
          "POST",
          "/irrigation/drafts/" + draft.draftId + "/publish",
          {},
          manager,
        );
        const plans = await call("GET", "/crops/plots/P01/plantings");
        assert.equal(plans[0].id, receipt.plantingId);
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
