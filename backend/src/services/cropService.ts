import { randomUUID } from "node:crypto";
import type {
  CropAssessment,
  CropCandidate,
  CropCriterion,
} from "@dzagri/shared";
import { cropCatalog, cropModelVersion } from "./cropCatalog.js";
import type { CropRequest, PlotConditions } from "../models/cropSchemas.js";
import { db, transaction, audit } from "./aquaDatabase.js";
import { requirePool, type Principal } from "../middleware/requireManager.js";
import { AppError } from "../utils/appError.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS plot_conditions (
    plot_id TEXT PRIMARY KEY REFERENCES plots(id), revision INTEGER NOT NULL, data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS crop_assessments (
    id TEXT PRIMARY KEY, plot_id TEXT NOT NULL REFERENCES plots(id), actor TEXT NOT NULL,
    created_at TEXT NOT NULL, snapshot TEXT NOT NULL, result TEXT NOT NULL, selection TEXT
  );

`);
export function accessiblePlot(user: Principal, plotId: string) {
  const row = db.prepare("SELECT * FROM plots WHERE id=?").get(plotId);
  if (!row) throw new AppError("Unknown plot", 404);
  requirePool(user, String(row.pool_id));
  if (user.role === "farmer" && user.id !== row.farmer_id)
    throw new AppError("Plot access denied", 403);
  return row;
}
function inputSnapshot(plotId: string) {
  return JSON.stringify({
    revision: db
      .prepare(
        "SELECT revision FROM pools WHERE id=(SELECT pool_id FROM plots WHERE id=?)",
      )
      .get(plotId),
    plot: db.prepare("SELECT * FROM plots WHERE id=?").get(plotId),
    conditions:
      db.prepare("SELECT * FROM plot_conditions WHERE plot_id=?").get(plotId) ??
      null,
    planting:
      db.prepare("SELECT * FROM crop_plantings WHERE plot_id=?").get(plotId) ??
      null,
  });
}
export function saveConditions(
  user: Principal,
  plotId: string,
  input: PlotConditions,
) {
  return transaction(() => {
    const plot = accessiblePlot(user, plotId);
    db.prepare(
      `INSERT INTO plot_conditions VALUES (?,1,?) ON CONFLICT(plot_id) DO UPDATE
      SET revision=plot_conditions.revision+1,data=excluded.data`,
    ).run(plotId, JSON.stringify(input));
    audit(
      user.id,
      "crop.conditions.updated",
      String(plot.pool_id),
      plotId,
      input,
    );
    return {
      plotId,
      ...db
        .prepare("SELECT revision FROM plot_conditions WHERE plot_id=?")
        .get(plotId),
      ...input,
    };
  });
}
function waterAssessment(
  input: CropRequest,
  cropId: string,
): CropCandidate["water"] {
  const supply = input.waterAvailability;
  const demand = input.waterDemandEstimates?.find((e) => e.cropId === cropId);
  const missing = [];
  if (!supply) missing.push("Plot water availability");
  if (!demand) missing.push("Crop gross irrigation demand estimate");
  if (!supply || !demand)
    return { status: "unassessed", coverage: null, reasons: missing };
  const matches = (v: { periodStart: string; periodEnd: string }) =>
    v.periodStart === input.plantingDate && v.periodEnd === input.assessmentEnd;
  if (!matches(supply) || !matches(demand))
    return {
      status: "unassessed",
      coverage: null,
      reasons: [
        "Supply and demand must both cover exactly the assessment period.",
      ],
    };
  if (demand.volumeM3 === 0)
    return {
      status: "no_irrigation_demand",
      coverage: null,
      reasons: ["The supplied estimate has zero gross irrigation demand."],
      supplyM3: supply.volumeM3,
      demandM3: 0,
    };
  return {
    status: supply.volumeM3 >= demand.volumeM3 ? "volume_covered" : "shortfall",
    coverage: supply.volumeM3 / demand.volumeM3,
    supplyM3: supply.volumeM3,
    demandM3: demand.volumeM3,
    reasons: [
      "Volume comparison uses supplied estimates. Delivery timing remains unassessed.",
    ],
  };
}
export function assessCrops(
  input: CropRequest,
  conditions: PlotConditions | null,
): CropCandidate[] {
  const days =
    (Date.parse(input.assessmentEnd) - Date.parse(input.plantingDate)) /
    86400000;
  return cropCatalog
    .map((profile): CropCandidate => {
      const criteria: CropCriterion[] = [];
      const range = (
        name: string,
        value: number | undefined,
        bounds: readonly number[],
      ) => {
        criteria.push({
          criterion: name,
          status:
            value === undefined
              ? "missing"
              : value >= bounds[0] && value <= bounds[1]
                ? "pass"
                : "conditional",
          reason:
            value === undefined
              ? "Input is missing."
              : value +
                " compared with preferred range " +
                bounds[0] +
                " to " +
                bounds[1] +
                ".",
          sources: [...profile.sources],
        });
      };
      range("soil_pH", conditions?.soilPh, profile.ph);
      const climateMatches =
        input.climate &&
        input.climate.periodStart === input.plantingDate &&
        input.climate.periodEnd === input.assessmentEnd;
      range(
        "temperature",
        climateMatches ? input.climate?.meanTemperatureC : undefined,
        profile.temperature,
      );
      criteria.push({
        criterion: "drainage",
        status:
          !conditions?.drainage || conditions.drainage === "unknown"
            ? "missing"
            : conditions.drainage === "well_drained"
              ? "pass"
              : "conditional",
        reason:
          "Profile assumes well-drained soil. Waterlogging requires site review.",
        sources: [...profile.sources],
      });
      const windows =
        conditions?.plantingWindows.filter(
          (w) => w.cropId === profile.cropId,
        ) ?? [];
      criteria.push({
        criterion: "planting_window",
        status:
          windows.length === 0
            ? "missing"
            : windows.some(
                  (w) =>
                    w.start <= input.plantingDate &&
                    w.end >= input.plantingDate,
                )
              ? "pass"
              : "fail",
        reason: windows.length
          ? "Checked against the recorded local planting windows."
          : "A sourced local planting window is required.",
        sources: windows.map((w) => w.source),
      });
      criteria.push({
        criterion: "growing_period",
        status: days >= profile.minimumDays ? "pass" : "fail",
        reason:
          days +
          " days available; this generic profile requires at least " +
          profile.minimumDays +
          " days.",
        sources: [...profile.sources],
      });
      const missing = criteria.some((c) => c.status === "missing");
      const failed = criteria.some((c) => c.status === "fail");
      const water = waterAssessment(input, profile.cropId);
      const status = failed
        ? "unsuitable"
        : missing
          ? "insufficient_data"
          : criteria.some((c) => c.status === "conditional") ||
              water.status !== "volume_covered"
            ? "conditional"
            : "suitable";
      return {
        cropId: profile.cropId,
        crop: profile.name,
        profileVersion: profile.version,
        status,
        suitabilityScore: missing
          ? null
          : Math.round(
              (100 * criteria.filter((c) => c.status === "pass").length) /
                criteria.length,
            ),
        criteria,
        water,
        assumptions: [
          ...profile.assumptions,
          "Equal-weight criterion pass count is a prototype score.",
          "Local cultivar, frost, pests, salinity and delivery timing require further review.",
          ...(conditions?.assumptions ? [conditions.assumptions] : []),
        ],
        sources: [...profile.sources],
      };
    })
    .sort((a, b) => {
      const order = {
        suitable: 0,
        conditional: 1,
        insufficient_data: 2,
        unsuitable: 3,
      };
      return (
        order[a.status] - order[b.status] ||
        (b.suitabilityScore ?? -1) - (a.suitabilityScore ?? -1) ||
        a.cropId.localeCompare(b.cropId)
      );
    });
}
export function recommendCrops(
  input: CropRequest,
  user: Principal,
): CropAssessment {
  return transaction(() => {
    const plot = accessiblePlot(user, input.plotId);
    if (!plot.active)
      throw new AppError(
        "Activate the plot before requesting recommendations",
        409,
      );
    const row = db
      .prepare("SELECT data FROM plot_conditions WHERE plot_id=?")
      .get(input.plotId);
    const conditions = row
      ? (JSON.parse(String(row.data)) as PlotConditions)
      : null;
    const assessment: CropAssessment = {
      assessmentId: randomUUID(),
      plotId: input.plotId,
      plantingDate: input.plantingDate,
      assessmentEnd: input.assessmentEnd,
      modelVersion: cropModelVersion,
      createdAt: new Date().toISOString(),
      request: input,
      candidates: assessCrops(input, conditions),
    };
    db.prepare("INSERT INTO crop_assessments VALUES (?,?,?,?,?,?,NULL)").run(
      assessment.assessmentId,
      input.plotId,
      user.id,
      assessment.createdAt,
      inputSnapshot(input.plotId),
      JSON.stringify(assessment),
    );
    audit(
      user.id,
      "crop.assessed",
      String(plot.pool_id),
      assessment.assessmentId,
    );
    return assessment;
  });
}
export function getAssessment(id: string, user: Principal) {
  const row = db.prepare("SELECT * FROM crop_assessments WHERE id=?").get(id);
  if (!row) throw new AppError("Unknown assessment", 404);
  const plot = accessiblePlot(user, String(row.plot_id));
  return {
    row,
    plot,
    result: JSON.parse(String(row.result)) as CropAssessment,
  };
}
export function selectCrop(
  id: string,
  cropId: string,
  acknowledge: boolean,
  user: Principal,
) {
  return transaction(() => {
    const { row, plot, result } = getAssessment(id, user);
    if (user.role !== "farmer" || user.id !== plot.farmer_id)
      throw new AppError("Only the plot owner can select its crop", 403);
    if (row.selection) {
      const receipt = JSON.parse(String(row.selection));
      if (receipt.cropId !== cropId)
        throw new AppError("Assessment already used for another crop", 409);
      return receipt;
    }
    if (
      !plot.active ||
      row.snapshot !== inputSnapshot(String(plot.id)) ||
      result.modelVersion !== cropModelVersion
    )
      throw new AppError(
        "Assessment is stale. Request a new recommendation.",
        409,
      );
    const candidate = result.candidates.find((c) => c.cropId === cropId);
    if (
      candidate &&
      !cropCatalog.some(
        (p) =>
          p.cropId === candidate.cropId &&
          p.version === candidate.profileVersion,
      )
    )
      throw new AppError(
        "Crop profile changed. Request a new recommendation.",
        409,
      );
    if (
      !candidate ||
      candidate.status === "unsuitable" ||
      candidate.status === "insufficient_data"
    )
      throw new AppError("Crop requires a complete eligible assessment", 409);
    if (!acknowledge)
      throw new AppError(
        "Acknowledge the assessment assumptions before selection",
        409,
      );
    const receipt = {
      assessmentId: id,
      plotId: String(plot.id),
      cropId,
      plantingDate: result.plantingDate,
      selectedAt: new Date().toISOString(),
    };
    db.prepare("UPDATE plots SET crop=? WHERE id=?").run(cropId, plot.id);
    db.prepare("DELETE FROM daily_inputs WHERE plot_id=?").run(plot.id);
    db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
      plot.pool_id,
    );
    db.prepare(
      `INSERT INTO crop_plantings VALUES (?,?,?,?) ON CONFLICT(plot_id) DO UPDATE
      SET crop_id=excluded.crop_id,planting_date=excluded.planting_date,assessment_id=excluded.assessment_id`,
    ).run(plot.id, cropId, result.plantingDate, id);
    db.prepare("UPDATE crop_assessments SET selection=? WHERE id=?").run(
      JSON.stringify(receipt),
      id,
    );
    audit(
      user.id,
      "crop.selected",
      String(plot.pool_id),
      String(plot.id),
      receipt,
    );
    return receipt;
  });
}
