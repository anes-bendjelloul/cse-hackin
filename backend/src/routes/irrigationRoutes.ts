import { Router } from "express";
import { optimizeIrrigationAllocations } from "../controllers/irrigationController.js";
import { validateBody } from "../middleware/validateBody.js";
import { irrigationOptimizationRequestSchema } from "../models/schemas.js";

import { aquaResourceRoutes } from "./aquaResourceRoutes.js";
import { db } from "../services/aquaDatabase.js";
import { z } from "zod";
import { eligiblePlots } from "../services/irrigationService.js";
import { getFarmerQuota, publishDraft } from "../services/quotaStore.js";
import { AppError } from "../utils/appError.js";
import {
  requireFarmer,
  requireManager,
  requirePool,
} from "../middleware/requireManager.js";

export const irrigationRoutes = Router();
irrigationRoutes.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
irrigationRoutes.post(
  "/optimize",
  requireManager,
  validateBody(irrigationOptimizationRequestSchema),
  optimizeIrrigationAllocations,
);

const publicationSchema = z
  .object({ approveEmergency: z.boolean().optional() })
  .strict();
const quotaQuery = irrigationOptimizationRequestSchema
  .pick({ poolId: true, day: true })
  .strict();

irrigationRoutes.post(
  "/drafts/:draftId/publish",
  requireManager,
  validateBody(publicationSchema),
  (req, res) => {
    const { draftId } = req.params;
    if (typeof draftId !== "string")
      throw new AppError("Invalid draft ID", 400);
    const row = db.prepare("SELECT pool FROM drafts WHERE id=?").get(draftId);
    if (!row) throw new AppError("Unknown draft", 404);
    requirePool(res.locals.user, String(row.pool));
    const data = publishDraft(
      draftId,
      req.body.approveEmergency === true,
      eligiblePlots,
      res.locals.user.id,
    );
    res.json({ data, source: "stored" });
  },
);

irrigationRoutes.get("/quotas/me", requireFarmer, (req, res) => {
  const query = quotaQuery.safeParse(req.query);
  if (!query.success) throw new AppError("Provide poolId and day", 400);
  requirePool(res.locals.user, query.data.poolId);
  const data = getFarmerQuota(
    res.locals.farmerId,
    query.data.poolId,
    query.data.day,
  );
  res
    .set("Cache-Control", "private, no-store")
    .json({ data, source: "stored" });
});

irrigationRoutes.get("/drafts", requireManager, (req, res) => {
  const result = z
    .object({
      poolId: z.string().min(1),
      day: z.string().date(),
      before: z.coerce.number().int().positive().optional(),
    })
    .strict()
    .safeParse(req.query);
  if (!result.success) throw new AppError("Provide poolId and day", 400);
  const { poolId, day, before } = result.data;
  requirePool(res.locals.user, poolId);
  res.json({
    data: db
      .prepare(
        "SELECT rowid AS cursor,id AS draftId,created_by,created_at,published,published_by,emergency_approved FROM drafts WHERE pool=? AND day=? AND rowid<? ORDER BY rowid DESC LIMIT 100",
      )
      .all(poolId, day, before ?? Number.MAX_SAFE_INTEGER),
  });
});
irrigationRoutes.get("/drafts/:draftId", requireManager, (req, res) => {
  if (typeof req.params.draftId !== "string")
    throw new AppError("Invalid draft ID", 400);
  const row = db
    .prepare("SELECT * FROM drafts WHERE id=?")
    .get(req.params.draftId);
  if (!row) throw new AppError("Unknown draft", 404);
  requirePool(res.locals.user, String(row.pool));
  res.json({
    data: {
      ...JSON.parse(String(row.plan)),
      draftId: row.id,
      inputs: JSON.parse(String(row.inputs)),
      snapshot: row.snapshot ? JSON.parse(String(row.snapshot)) : null,
      createdBy: row.created_by,
      createdAt: row.created_at,
      publishedAt: row.published,
      publishedBy: row.published_by,
      emergencyApproved: Boolean(row.emergency_approved),
    },
  });
});
irrigationRoutes.use(aquaResourceRoutes);
