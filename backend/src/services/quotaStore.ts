import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { FarmerQuota, IrrigationDraft, QuotaPublication } from "@dzagri/shared";
import { env } from "../config/env.js";
import { AppError } from "../utils/appError.js";
import type { PlotInput } from "./irrigation.js";

const db = new DatabaseSync(env.AQUAQUOTA_DB_PATH ??
  fileURLToPath(new URL("../../aquaquota.sqlite", import.meta.url)));
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY, pool TEXT NOT NULL, day TEXT NOT NULL,
    inputs TEXT NOT NULL, plan TEXT NOT NULL,
    published TEXT, emergency_approved INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS drafts_scope ON drafts(pool, day);
`);

export function saveDraft(plan: IrrigationDraft, plots: PlotInput[]) {
  const draftId = randomUUID();
  db.prepare("INSERT INTO drafts(id, pool, day, inputs, plan) VALUES (?, ?, ?, ?, ?)")
    .run(draftId, plan.poolId, plan.day, JSON.stringify(plots), JSON.stringify(plan));
  return { ...plan, draftId };
}

export function publishDraft(draftId: string, approveEmergency: boolean,
  currentPlots: (pool: string, day: string) => PlotInput[]): QuotaPublication {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId);
    if (!row) throw new AppError("Unknown draft", 404);
    const plan: IrrigationDraft = JSON.parse(String(row.plan));
    const { poolId, day } = plan;
    const emergencyApproved = plan.status === "infeasible_fallback";
    let publishedAt = String(row.published);
    if (row.published === null) {
      const latest = db.prepare("SELECT id FROM drafts WHERE pool = ? AND day = ? ORDER BY rowid DESC LIMIT 1")
        .get(poolId, day);
      if (latest?.id !== draftId || row.inputs !== JSON.stringify(currentPlots(poolId, day))) {
        throw new AppError("Draft is stale. Review the latest calculation.", 409);
      }
      if (emergencyApproved && !approveEmergency) {
        throw new AppError("Minimum coverage is infeasible. Explicit emergency approval required.", 409);
      }
      publishedAt = new Date().toISOString();
      db.prepare("UPDATE drafts SET published = ?, emergency_approved = ? WHERE id = ?")
        .run(publishedAt, Number(emergencyApproved), draftId);
    }
    db.exec("COMMIT");
    return { draftId, poolId, day, publishedAt, emergencyApproved };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getFarmerQuota(farmerId: string, poolId: string, day: string): FarmerQuota | null {
  const row = db.prepare(`SELECT * FROM drafts WHERE pool = ? AND day = ? AND published IS NOT NULL
    ORDER BY rowid DESC LIMIT 1`).get(poolId, day);
  if (!row) return null;
  const plan: IrrigationDraft = JSON.parse(String(row.plan));
  const farmer = plan.farmers.find(f => f.farmerId === farmerId);
  if (!farmer) return null;
  const plots = plan.plots.filter(p => p.farmerId === farmerId)
    .map(({ plotId, crop, allocatedM3 }) => ({ plotId, crop, allocatedM3 }));
  return { draftId: String(row.id), poolId, day, publishedAt: String(row.published),
    emergencyApproved: Boolean(row.emergency_approved), farmerId, allocatedM3: farmer.allocatedM3, plots };
}
