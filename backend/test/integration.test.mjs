import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";

test("planting, weather, seasonal planning and shared farm integration", async (t) => {
  const manager = randomBytes(32).toString("hex"),
    farmer = randomBytes(32).toString("hex"),
    other = randomBytes(32).toString("hex");
  Object.assign(process.env, {
    AQUAQUOTA_DB_PATH: ":memory:",
    AQUAQUOTA_SEED_DEMO: "true",
    MANAGER_API_TOKEN: manager,
    F01_API_TOKEN: farmer,
    F02_API_TOKEN: other,
  });
  const { app } = await import("../dist/app.js");
  const { db } = await import("../dist/services/aquaDatabase.js");
  const { shiftDate, stageAt } = await import("../dist/services/cropStages.js");
  const { fetchOpenMeteo, saveWeather } =
    await import("../dist/services/climateService.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  async function call(method, path, body, token = farmer, status = 200) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result.data;
  }
  const today = new Date().toISOString().slice(0, 10),
    start = shiftDate(today, -10),
    end = shiftDate(start, 180);
  const weatherDays = Array.from({ length: 180 }, (_, i) => ({
    day: shiftDate(start, i),
    meanTemperatureC: 19,
    referenceEtMm: 4,
    precipitationMm: 1,
  }));
  let weather, scenario, plan;
  try {
    await t.test(
      "farm API uses the same owned plots and nullable unmeasured fields",
      async () => {
        let farms = await call("GET", "/farms");
        assert.deepEqual(
          farms.map((f) => f.id),
          ["P01"],
        );
        assert.equal(farms[0].latitude, null);
        await call("PUT", "/climate/plots/P01/location", {
          latitude: 34.85,
          longitude: 5.73,
        });
        farms = await call("GET", "/farms");
        assert.equal(farms[0].latitude, 34.85);
        assert.equal(farms[0].availableWaterM3, null);
        assert.equal(
          (await call("GET", "/farms", undefined, manager)).length,
          3,
        );
        await call(
          "PUT",
          "/climate/plots/P01/location",
          { latitude: 1, longitude: 2 },
          other,
          403,
        );
      },
    );
    await t.test(
      "weather import validates every day and builds auditable seasonal estimates",
      async () => {
        await call(
          "POST",
          "/climate/plots/P01/weather",
          {
            periodStart: start,
            periodEnd: end,
            source: "Test weather",
            days: weatherDays.slice(1),
          },
          farmer,
          422,
        );
        weather = await call(
          "POST",
          "/climate/plots/P01/weather",
          {
            periodStart: start,
            periodEnd: end,
            source: "Synthetic integration weather",
            days: weatherDays,
          },
          farmer,
          201,
        );
        scenario = await call(
          "POST",
          "/climate/plots/P01/seasonal-estimates",
          {
            weatherId: weather.weatherId,
            effectiveRainFraction: 0.5,
            assumptions: "Half of rainfall effective; synthetic test",
          },
          farmer,
          201,
        );
        const estimate = scenario.waterDemandEstimates.find(
          (e) => e.cropId === "tomato",
        );
        // 135-day generic cycle with daily net depths 1.3,2.5,4.1,2.7 mm, then fallow.
        assert.ok(Math.abs(estimate.volumeM3 - 3705) < 1e-8);
        assert.equal(scenario.climate.meanTemperatureC, 19);
        assert.equal(
          scenario.dailyBreakdown[0].days.at(-1).stage,
          "after_cycle",
        );
        const conditions = {
          region: "Test",
          soilPh: 6,
          drainage: "well_drained",
          observedAt: start,
          source: "Synthetic",
          assumptions: "Local test calendar",
          plantingWindows: ["tomato", "potato", "wheat"].map((cropId) => ({
            cropId,
            start: shiftDate(start, -1),
            end: shiftDate(end, 1),
            source: "Test calendar",
          })),
        };
        await call("PUT", "/crops/plots/P01/conditions", conditions);
        const assessment = await call("POST", "/crops/recommend", {
          plotId: "P01",
          plantingDate: start,
          assessmentEnd: end,
          scenarioId: scenario.scenarioId,
        });
        assert.equal(assessment.request.waterDemandEstimates.length, 3);
        assert.equal(
          assessment.candidates.find((c) => c.cropId === "tomato").water.status,
          "unassessed",
        );
        plan = await call(
          "POST",
          "/crops/assessments/" + assessment.assessmentId + "/select",
          { cropId: "wheat", acknowledgeLimitations: true },
        );
        assert.equal(plan.status, "planned");
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "tomato",
        );
      },
    );
    await t.test(
      "history paginates within owner access and planning preserves daily inputs",
      async () => {
        await call("POST", "/crops/recommend", {
          plotId: "P01",
          plantingDate: start,
          assessmentEnd: end,
          scenarioId: scenario.scenarioId,
        });
        const response = await fetch(
          base + "/crops/plots/P01/assessments?limit=1",
          { headers: { Authorization: "Bearer " + farmer } },
        );
        const page = await response.json();
        assert.equal(page.data.length, 1);
        assert.ok(page.nextCursor);
        const next = await call(
          "GET",
          "/crops/plots/P01/assessments?limit=1&before=" + page.nextCursor,
        );
        assert.notEqual(next[0].assessmentId, page.data[0].assessmentId);
        await call(
          "GET",
          "/crops/plots/P01/assessments",
          undefined,
          other,
          403,
        );
        assert.equal(
          db
            .prepare(
              "SELECT count(*) AS n FROM daily_inputs WHERE plot_id='P01'",
            )
            .get().n,
          1,
        );
      },
    );
    await t.test(
      "future planting activation is rejected and cancellation is repeatable",
      async () => {
        const plantingDate = shiftDate(today, 1),
          assessmentEnd = shiftDate(plantingDate, 150);
        const result = await call("POST", "/crops/recommend", {
          plotId: "P01",
          plantingDate,
          assessmentEnd,
          climate: {
            periodStart: plantingDate,
            periodEnd: assessmentEnd,
            meanTemperatureC: 19,
            source: "Test climate",
          },
        });
        const future = await call(
          "POST",
          "/crops/assessments/" + result.assessmentId + "/select",
          { cropId: "wheat", acknowledgeLimitations: true },
        );
        await call(
          "POST",
          "/crops/plantings/" + future.plantingId + "/activate",
          {},
          farmer,
          409,
        );
        const cancelled = await call(
          "POST",
          "/crops/plantings/" + future.plantingId + "/cancel",
          {},
        );
        assert.deepEqual(
          await call(
            "POST",
            "/crops/plantings/" + future.plantingId + "/cancel",
            {},
          ),
          cancelled,
        );
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "tomato",
        );
      },
    );
    await t.test(
      "activation changes current crop atomically and stage generation fills daily inputs",
      async () => {
        await call(
          "POST",
          "/crops/plantings/" + plan.plantingId + "/activate",
          {},
          manager,
          403,
        );
        const receipt = await call(
          "POST",
          "/crops/plantings/" + plan.plantingId + "/activate",
          {},
        );
        assert.deepEqual(
          await call(
            "POST",
            "/crops/plantings/" + plan.plantingId + "/activate",
            {},
          ),
          receipt,
        );
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "wheat",
        );
        const daily = await call(
          "POST",
          "/climate/plots/P01/weather",
          {
            periodStart: today,
            periodEnd: shiftDate(today, 1),
            source: "Synthetic weather",
            days: [
              {
                day: today,
                meanTemperatureC: 19,
                referenceEtMm: 4,
                precipitationMm: 1,
              },
            ],
          },
          farmer,
          201,
        );
        const input = {
          weatherId: daily.weatherId,
          effectiveRainFraction: 0.5,
          assumptions: "Test rainfall conversion",
        };
        await call(
          "POST",
          "/climate/plots/P01/demand/generate",
          input,
          farmer,
          401,
        );
        const generated = await call(
          "POST",
          "/climate/plots/P01/demand/generate",
          input,
          manager,
        );
        assert.equal(generated.days[0].cropCoefficient, 0.35);
        assert.ok(Math.abs(generated.days[0].demandM3 - 9) < 1e-9);
        await call(
          "POST",
          "/climate/plots/P01/demand/generate",
          input,
          manager,
          409,
        );
        await call(
          "POST",
          "/climate/plots/P01/demand/generate",
          { ...input, overwrite: true },
          manager,
        );
        assert.equal(
          stageAt("wheat", start, shiftDate(start, 15)).cropCoefficient,
          0.75,
        );
        assert.equal(
          stageAt("wheat", start, shiftDate(start, 40)).cropCoefficient,
          1.15,
        );
        assert.throws(
          () => stageAt("wheat", start, shiftDate(start, 120)),
          /exceeds/,
        );
        await call(
          "PUT",
          "/crops/plantings/" + plan.plantingId + "/schedule",
          {
            days: [15, 25, 50, 30],
            kc: [0.4, 0.8, 1.1, 0.5],
            source: "Reviewed test schedule",
            assumptions: "Test calibration",
          },
          manager,
        );
        assert.equal(
          db
            .prepare(
              "SELECT count(*) AS n FROM daily_inputs WHERE plot_id='P01' AND day>=?",
            )
            .get(start).n,
          0,
        );
      },
    );
    await t.test(
      "provider parsing, date mapping, gaps and outages are deterministic",
      async () => {
        const response = {
          daily: {
            time: ["2020-01-01", "2020-01-02"],
            temperature_2m_mean: [18, 20],
            precipitation_sum: [0, 2],
            et0_fao_evapotranspiration: [3, 4],
          },
        };
        let requested;
        const data = await fetchOpenMeteo(
          { latitude: 34.85, longitude: 5.73 },
          today,
          shiftDate(today, 2),
          "historical_analogue",
          "2020-01-01",
          async (url) => {
            requested = String(url);
            return new Response(JSON.stringify(response));
          },
        );
        assert.ok(requested.startsWith("https://archive-api.open-meteo.com/"));
        assert.equal(data.days[0].day, today);
        assert.equal(data.referenceStart, "2020-01-01");
        const record = saveWeather(
          { id: "F01", name: "Farmer", role: "farmer" },
          "P01",
          data,
          { latitude: 34.85, longitude: 5.73 },
        );
        await call(
          "POST",
          "/climate/plots/P01/demand/generate",
          {
            weatherId: record.weatherId,
            effectiveRainFraction: 0,
            assumptions: "Test",
          },
          manager,
          422,
        );
        await assert.rejects(
          fetchOpenMeteo(
            { latitude: 1, longitude: 2 },
            "2020-01-01",
            "2020-01-03",
            "historical",
            undefined,
            async () => new Response("{}"),
          ),
          /incomplete/,
        );
        await assert.rejects(
          fetchOpenMeteo(
            { latitude: 1, longitude: 2 },
            "2020-01-01",
            "2020-01-03",
            "historical",
            undefined,
            async () => {
              throw Error("offline");
            },
          ),
          /unavailable/,
        );
        await assert.rejects(
          fetchOpenMeteo(
            { latitude: 1, longitude: 2 },
            "2020-01-01",
            "2020-01-03",
            "historical",
            undefined,
            async () =>
              new Response(
                JSON.stringify({
                  ...response,
                  daily: { ...response.daily, temperature_2m_mean: [18, null] },
                }),
              ),
          ),
          /incomplete/,
        );
      },
    );
    await t.test(
      "stale scenarios cannot be reused and completion ends the active crop",
      async () => {
        await call(
          "POST",
          "/crops/recommend",
          {
            plotId: "P01",
            plantingDate: start,
            assessmentEnd: end,
            scenarioId: scenario.scenarioId,
          },
          farmer,
          409,
        );
        await call(
          "POST",
          "/crops/plantings/" + plan.plantingId + "/complete",
          {},
        );
        assert.equal(
          db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop,
          "fallow",
        );
        assert.equal(await call("GET", "/crops/plots/P01/planting"), null);
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
