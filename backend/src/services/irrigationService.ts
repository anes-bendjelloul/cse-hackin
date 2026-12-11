import { saveDraft } from "./quotaStore.js";
import type { IrrigationDraftRequest } from "@dzagri/shared";
import { proposeAllocation, type PlotInput } from "./irrigation.js";
import { AppError } from "../utils/appError.js";

// Synthetic registration, daily weather and policy inputs from report section 5.
const demoPlots: PlotInput[] = [
  { plotId: "P01", farmerId: "F01", crop: "tomato", areaHa: 0.8, priority: 3 },
  { plotId: "P02", farmerId: "F02", crop: "potato", areaHa: 0.7, priority: 2 },
  { plotId: "P03", farmerId: "F03", crop: "wheat", areaHa: 0.5, priority: 1 },
].map(plot => ({
  ...plot, poolId: "demo", day: "2026-12-11", cropCoefficient: 1,
  referenceEtMm: 4, effectiveRainMm: 0, efficiency: 0.8,
}));

export function eligiblePlots(poolId: string, day: string) {
  return demoPlots.filter(plot => plot.poolId === poolId && plot.day === day);
}

export function optimizeIrrigation(input: IrrigationDraftRequest) {
  const { poolId, day, availableWaterM3, minimumCoverage } = input;
  const plots = eligiblePlots(poolId, day);
  if (!plots.length) throw new AppError("No eligible plots for this pool and day", 404);
  return saveDraft(proposeAllocation(poolId, day, availableWaterM3, minimumCoverage, plots), plots);
}
