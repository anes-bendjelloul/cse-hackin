import { db } from "./aquaDatabase.js";
import type { PlotInput } from "./irrigation.js";
import { estimateDemand } from "./irrigation.js";
import { AppError } from "../utils/appError.js";

export function demandInputs(pool: string, day: string) {
  const rows = db
    .prepare(
      `SELECT p.*,d.kc,d.et,d.rain,d.source,d.assumptions FROM plots p
    LEFT JOIN daily_inputs d ON d.plot_id=p.id AND d.day=?
    WHERE p.pool_id=? AND p.active=1 AND p.crop<>'fallow' ORDER BY p.id`,
    )
    .all(day, pool);
  if (!rows.length)
    throw new AppError("No eligible plots for this pool and day", 404);
  const missing = rows.filter((row) => row.kc === null).map((row) => row.id);
  if (missing.length)
    throw new AppError("Daily demand inputs are missing", 422, {
      plotIds: missing,
      day,
    });
  return rows.map((row) => ({
    plotId: String(row.id),
    farmerId: String(row.farmer_id),
    poolId: pool,
    day,
    crop: String(row.crop),
    areaHa: Number(row.area),
    efficiency: Number(row.efficiency),
    cropCoefficient: Number(row.kc),
    referenceEtMm: Number(row.et),
    effectiveRainMm: Number(row.rain),
    source: String(row.source),
    assumptions: String(row.assumptions),
  }));
}
export function getPolicy(pool: string, day: string) {
  const row = db
    .prepare("SELECT * FROM policies WHERE pool_id=? AND day=?")
    .get(pool, day);
  if (!row)
    throw new AppError(
      "Define the daily budget and priority policy first",
      422,
    );
  return {
    availableWaterM3: Number(row.water),
    minimumCoverage: Number(row.alpha),
    priorities: JSON.parse(String(row.priorities)) as Record<string, number>,
    revision: Number(row.revision),
  };
}
export function eligiblePlots(pool: string, day: string): PlotInput[] {
  const policy = getPolicy(pool, day);
  const inputs = demandInputs(pool, day);
  const missing = inputs
    .filter((p) => !Object.hasOwn(policy.priorities, p.plotId))
    .map((p) => p.plotId);
  if (missing.length)
    throw new AppError("Priority policy is incomplete", 422, {
      plotIds: missing,
    });
  return inputs.map((p) => ({ ...p, priority: policy.priorities[p.plotId] }));
}
export function snapshot(pool: string, day: string) {
  const resource = db
    .prepare("SELECT revision FROM pools WHERE id=?")
    .get(pool);
  return JSON.stringify({
    poolRevision: resource?.revision,
    policy: getPolicy(pool, day),
    plots: eligiblePlots(pool, day),
  });
}
export function demandSummary(pool: string, day: string) {
  const plots = demandInputs(pool, day).map((plot) => ({
    ...plot,
    demandM3: estimateDemand({ ...plot, priority: 1 }),
  }));
  const farmers = new Map<string, number>();
  for (const plot of plots)
    farmers.set(
      plot.farmerId,
      (farmers.get(plot.farmerId) ?? 0) + plot.demandM3,
    );
  return {
    poolId: pool,
    day,
    plots,
    farmers: [...farmers].map(([farmerId, demandM3]) => ({
      farmerId,
      demandM3,
    })),
    demandM3: plots.reduce((total, p) => total + p.demandM3, 0),
  };
}
