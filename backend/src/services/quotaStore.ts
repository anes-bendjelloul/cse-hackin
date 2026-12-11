import { randomUUID } from "node:crypto";
import type {
  FarmerQuota,
  IrrigationDraft,
  QuotaPublication,
} from "@dzagri/shared";
import { AppError } from "../utils/appError.js";
import type { PlotInput } from "./irrigation.js";
import { db, audit } from "./aquaDatabase.js";
import { snapshot } from "./aquaData.js";

export function saveDraft(
  plan: IrrigationDraft,
  plots: PlotInput[],
  actor = "manager",
) {
  const draftId = randomUUID();
  db.prepare(
    "INSERT INTO drafts(id, pool, day, inputs, plan, snapshot, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    draftId,
    plan.poolId,
    plan.day,
    JSON.stringify(plots),
    JSON.stringify(plan),
    snapshot(plan.poolId, plan.day),
    actor,
    new Date().toISOString(),
  );
  audit(actor, "draft.created", plan.poolId, draftId);
  return { ...plan, draftId };
}

export function publishDraft(
  draftId: string,
  approveEmergency: boolean,
  currentPlots: (pool: string, day: string) => PlotInput[],
  actor = "manager",
): QuotaPublication {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId);
    if (!row) throw new AppError("Unknown draft", 404);
    const plan: IrrigationDraft = JSON.parse(String(row.plan));
    const { poolId, day } = plan;
    const emergencyApproved = plan.status === "infeasible_fallback";
    let publishedAt = String(row.published);
    if (row.published === null) {
      const latest = db
        .prepare(
          "SELECT id FROM drafts WHERE pool = ? AND day = ? ORDER BY rowid DESC LIMIT 1",
        )
        .get(poolId, day);
      let currentSnapshot: string;
      try {
        currentSnapshot = snapshot(poolId, day);
      } catch {
        throw new AppError(
          "Draft is stale. Recalculate with complete inputs.",
          409,
        );
      }
      if (
        latest?.id !== draftId ||
        row.snapshot !== currentSnapshot ||
        row.inputs !== JSON.stringify(currentPlots(poolId, day))
      ) {
        throw new AppError(
          "Draft is stale. Review the latest calculation.",
          409,
        );
      }
      if (emergencyApproved && !approveEmergency) {
        throw new AppError(
          "Minimum coverage is infeasible. Explicit emergency approval required.",
          409,
        );
      }
      publishedAt = new Date().toISOString();
      db.prepare(
        "UPDATE drafts SET published = ?, emergency_approved = ?, published_by = ? WHERE id = ?",
      ).run(publishedAt, Number(emergencyApproved), actor, draftId);
      audit(actor, "draft.published", poolId, draftId, { emergencyApproved });
    }
    db.exec("COMMIT");
    return { draftId, poolId, day, publishedAt, emergencyApproved };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getFarmerQuota(
  farmerId: string,
  poolId: string,
  day: string,
): FarmerQuota | null {
  const row = db
    .prepare(
      `SELECT * FROM drafts WHERE pool = ? AND day = ? AND published IS NOT NULL
    ORDER BY rowid DESC LIMIT 1`,
    )
    .get(poolId, day);
  if (!row) return null;
  const plan: IrrigationDraft = JSON.parse(String(row.plan));
  const farmer = plan.farmers.find((f) => f.farmerId === farmerId);
  if (!farmer) return null;
  const plots = plan.plots
    .filter((p) => p.farmerId === farmerId)
    .map(({ plotId, crop, allocatedM3 }) => ({ plotId, crop, allocatedM3 }));
  return {
    draftId: String(row.id),
    poolId,
    day,
    publishedAt: String(row.published),
    emergencyApproved: Boolean(row.emergency_approved),
    farmerId,
    allocatedM3: farmer.allocatedM3,
    plots,
  };
}
