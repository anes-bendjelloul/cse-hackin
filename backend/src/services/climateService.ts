import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, transaction, audit } from "./aquaDatabase.js";
import { accessiblePlot } from "./cropService.js";
import { activeStage } from "./plantingService.js";
import {
  stageProfiles,
  stageAt,
  stageVersion,
  stageSource,
  dayCount,
  shiftDate,
} from "./cropStages.js";
import { estimateDemand } from "./irrigation.js";
import type { Principal } from "../middleware/requireManager.js";
import { AppError } from "../utils/appError.js";

export const weatherDaySchema = z
  .object({
    day: z.string().date(),
    meanTemperatureC: z.number().finite().min(-80).max(70),
    referenceEtMm: z.number().finite().nonnegative().max(100),
    precipitationMm: z.number().finite().nonnegative().max(3000),
  })
  .strict();
export type WeatherDay = z.infer<typeof weatherDaySchema>;
export interface WeatherData {
  periodStart: string;
  periodEnd: string;
  kind: "historical" | "forecast" | "historical_analogue" | "manual";
  source: string;
  days: WeatherDay[];
  referenceStart?: string;
}
export function locationOf(plotId: string) {
  const row = db
    .prepare("SELECT latitude,longitude FROM plot_locations WHERE plot_id=?")
    .get(plotId);
  if (!row) throw new AppError("Set plot coordinates first", 422);
  return { latitude: Number(row.latitude), longitude: Number(row.longitude) };
}
export function validatePeriod(start: string, end: string) {
  const n = dayCount(start, end);
  if (!Number.isInteger(n) || n < 1 || n > 366)
    throw new AppError(
      "Period must contain 1 to 366 days; end is exclusive",
      400,
    );
  return n;
}
export function validateWeather(data: WeatherData) {
  const n = validatePeriod(data.periodStart, data.periodEnd);
  if (
    data.days.length !== n ||
    data.days.some((row, i) => row.day !== shiftDate(data.periodStart, i))
  )
    throw new AppError(
      "Weather must contain each day exactly once in chronological order",
      422,
    );
}
export async function fetchOpenMeteo(
  location: { latitude: number; longitude: number },
  start: string,
  end: string,
  kind: "historical" | "forecast" | "historical_analogue",
  referenceStart?: string,
  fetcher: typeof fetch = fetch,
): Promise<WeatherData> {
  const n = validatePeriod(start, end);
  const from = kind === "historical_analogue" ? referenceStart : start;
  if (!from)
    throw new AppError("Historical analogue requires referenceStart", 400);
  const until = shiftDate(from, n - 1);
  if (kind !== "forecast" && until >= new Date().toISOString().slice(0, 10))
    throw new AppError("Historical reference days must precede today", 400);
  const url = new URL(
    kind === "forecast"
      ? "https://api.open-meteo.com/v1/forecast"
      : "https://archive-api.open-meteo.com/v1/archive",
  );
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    start_date: from,
    end_date: until,
    timezone: "Africa/Algiers",
    daily: "temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration",
  }).toString();
  let payload: unknown;
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Provider status " + response.status);
    payload = await response.json();
  } catch {
    throw new AppError(
      "Weather provider unavailable or requested dates unsupported",
      502,
    );
  }
  const numeric = z.number().finite();
  const parsed = z
    .object({
      daily: z.object({
        time: z.array(z.string().date()),
        temperature_2m_mean: z.array(numeric),
        precipitation_sum: z.array(numeric.nonnegative()),
        et0_fao_evapotranspiration: z.array(numeric.nonnegative()),
      }),
    })
    .safeParse(payload);
  if (!parsed.success)
    throw new AppError("Weather provider returned incomplete data", 502);
  const raw = parsed.data.daily;
  if (
    [
      raw.time,
      raw.temperature_2m_mean,
      raw.precipitation_sum,
      raw.et0_fao_evapotranspiration,
    ].some((a) => a.length !== n) ||
    raw.time.some((day, i) => day !== shiftDate(from, i))
  )
    throw new AppError(
      "Weather provider did not cover every requested day",
      502,
    );
  const data: WeatherData = {
    periodStart: start,
    periodEnd: end,
    kind,
    referenceStart: kind === "historical_analogue" ? from : undefined,
    source: url.toString(),
    days: raw.time.map((_, i) => ({
      day: shiftDate(start, i),
      meanTemperatureC: raw.temperature_2m_mean[i],
      precipitationMm: raw.precipitation_sum[i],
      referenceEtMm: raw.et0_fao_evapotranspiration[i],
    })),
  };
  if (data.days.some((d) => !weatherDaySchema.safeParse(d).success))
    throw new AppError("Weather provider values outside supported range", 502);
  return data;
}
export function saveWeather(
  user: Principal,
  plotId: string,
  data: WeatherData,
  location: ReturnType<typeof locationOf>,
) {
  validateWeather(data);
  return transaction(() => {
    const plot = accessiblePlot(user, plotId);
    if (JSON.stringify(location) !== JSON.stringify(locationOf(plotId)))
      throw new AppError("Location changed during weather import", 409);
    const weatherId = randomUUID(),
      createdAt = new Date().toISOString();
    db.prepare("INSERT INTO weather_series VALUES (?,?,?,?,?)").run(
      weatherId,
      plotId,
      createdAt,
      JSON.stringify(location),
      JSON.stringify(data),
    );
    audit(user.id, "weather.imported", String(plot.pool_id), weatherId, {
      kind: data.kind,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
    });
    return { weatherId, createdAt, ...data };
  });
}
export function storedWeather(
  user: Principal,
  plotId: string,
  weatherId: string,
) {
  const plot = accessiblePlot(user, plotId);
  const row = db
    .prepare("SELECT * FROM weather_series WHERE id=? AND plot_id=?")
    .get(weatherId, plotId);
  if (!row) throw new AppError("Unknown plot weather series", 404);
  if (row.location !== JSON.stringify(locationOf(plotId)))
    throw new AppError("Weather location is stale; import again", 409);
  return { plot, row, data: JSON.parse(String(row.data)) as WeatherData };
}
function grossDemand(
  plot: ReturnType<typeof accessiblePlot>,
  crop: string,
  kc: number,
  day: WeatherDay,
  rainFraction: number,
) {
  const value = estimateDemand({
    plotId: String(plot.id),
    farmerId: String(plot.farmer_id),
    poolId: String(plot.pool_id),
    crop,
    day: day.day,
    areaHa: Number(plot.area),
    efficiency: Number(plot.efficiency),
    cropCoefficient: kc,
    referenceEtMm: day.referenceEtMm,
    effectiveRainMm: day.precipitationMm * rainFraction,
    priority: 1,
  });
  if (!Number.isFinite(value))
    throw new AppError("Demand exceeds numeric range", 422);
  return value;
}
export function seasonalScenario(
  user: Principal,
  plotId: string,
  weatherId: string,
  rainFraction: number,
  assumptions: string,
) {
  return transaction(() => {
    const { plot, row, data } = storedWeather(user, plotId, weatherId);
    const period = { periodStart: data.periodStart, periodEnd: data.periodEnd };
    const scenarioId = randomUUID();
    const source = JSON.stringify({
      weatherId,
      kind: data.kind,
      weatherSource: data.source,
      referenceStart: data.referenceStart,
      stageVersion,
      stageSource,
      effectiveRainFraction: rainFraction,
      assumptions,
      method:
        "Daily max(0,Kc*ET0-effectiveRain), scaled by plot area and efficiency; zero after one modeled crop cycle",
    });
    const estimates = [];
    const excluded = [];
    for (const [cropId, profile] of Object.entries(stageProfiles)) {
      const length = profile.days.reduce((a, b) => a + b, 0);
      if (data.days.length < length) {
        excluded.push({
          cropId,
          reason:
            "Weather period shorter than modeled " + length + " day crop cycle",
        });
        continue;
      }
      const days = data.days.map((day, i) => {
        if (i >= length)
          return {
            ...day,
            cropCoefficient: 0,
            stage: "after_cycle",
            demandM3: 0,
          };
        const stage = stageAt(cropId, data.periodStart, day.day);
        return {
          ...day,
          ...stage,
          demandM3: grossDemand(
            plot,
            cropId,
            stage.cropCoefficient,
            day,
            rainFraction,
          ),
        };
      });
      const volumeM3 = days.reduce((total, day) => total + day.demandM3, 0);
      estimates.push({
        cropId,
        ...period,
        scope: "plot" as const,
        boundary: "gross_irrigation" as const,
        volumeM3,
        source,
        days,
      });
    }
    const result = {
      scenarioId,
      plotId,
      weatherId,
      createdAt: new Date().toISOString(),
      kind: data.kind,
      referenceStart: data.referenceStart,
      assumptions,
      effectiveRainFraction: rainFraction,
      excluded,
      climate: {
        ...period,
        meanTemperatureC:
          data.days.reduce((s, d) => s + d.meanTemperatureC, 0) /
          data.days.length,
        source,
      },
      waterDemandEstimates: estimates.map(({ days, ...estimate }) => estimate),
      dailyBreakdown: estimates.map((e) => ({
        cropId: e.cropId,
        days: e.days,
      })),
    };
    db.prepare("INSERT INTO seasonal_scenarios VALUES (?,?,?,?,?)").run(
      scenarioId,
      plotId,
      result.createdAt,
      JSON.stringify({ plot, location: JSON.parse(String(row.location)) }),
      JSON.stringify(result),
    );
    audit(user.id, "seasonal.estimated", String(plot.pool_id), scenarioId);
    return result;
  });
}
export function generateDailyDemand(
  user: Principal,
  plotId: string,
  weatherId: string,
  rainFraction: number,
  assumptions: string,
  overwrite: boolean,
) {
  return transaction(() => {
    const { plot, data } = storedWeather(user, plotId, weatherId);
    if (user.role !== "manager")
      throw new AppError("Manager access required", 403);
    if (!plot.active) throw new AppError("Plot is inactive", 409);
    if (data.kind === "historical_analogue")
      throw new AppError(
        "Planning analogues cannot populate operational daily demand",
        422,
      );
    const generated = data.days.map((day) => {
      const stage = activeStage(plotId, day.day);
      if (stage.planting.crop_id !== plot.crop)
        throw new AppError("Active planting and plot crop differ", 409);
      grossDemand(
        plot,
        String(plot.crop),
        stage.cropCoefficient,
        day,
        rainFraction,
      );
      return {
        ...day,
        ...stage,
        effectiveRainMm: day.precipitationMm * rainFraction,
      };
    });
    if (
      !overwrite &&
      generated.some((day) =>
        db
          .prepare("SELECT 1 FROM daily_inputs WHERE plot_id=? AND day=?")
          .get(plotId, day.day),
      )
    )
      throw new AppError(
        "Existing demand inputs require explicit overwrite",
        409,
      );
    const put =
      db.prepare(`INSERT INTO daily_inputs VALUES (?,?,?,?,?,?,?) ON CONFLICT(plot_id,day)
      DO UPDATE SET kc=excluded.kc,et=excluded.et,rain=excluded.rain,source=excluded.source,assumptions=excluded.assumptions`);
    for (const day of generated)
      put.run(
        plotId,
        day.day,
        day.cropCoefficient,
        day.referenceEtMm,
        day.effectiveRainMm,
        JSON.stringify({
          weatherId,
          kind: data.kind,
          source: data.source,
          plantingId: day.planting.id,
          schedule: JSON.parse(String(day.planting.schedule)),
          stage: day.stage,
        }),
        JSON.stringify({ effectiveRainFraction: rainFraction, assumptions }),
      );
    db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
      plot.pool_id,
    );
    audit(user.id, "demand.generated", String(plot.pool_id), plotId, {
      weatherId,
      days: generated.length,
      rainFraction,
    });
    return {
      plotId,
      weatherId,
      days: generated.map((d) => ({
        day: d.day,
        stage: d.stage,
        cropCoefficient: d.cropCoefficient,
        demandM3: grossDemand(
          plot,
          String(plot.crop),
          d.cropCoefficient,
          d,
          rainFraction,
        ),
      })),
    };
  });
}
