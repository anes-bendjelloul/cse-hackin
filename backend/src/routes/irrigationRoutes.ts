import { Router } from "express";
import { optimizeIrrigationAllocations } from "../controllers/irrigationController.js";
import { validateBody } from "../middleware/validateBody.js";
import { irrigationOptimizationRequestSchema } from "../models/schemas.js";

import { z } from "zod";
import { eligiblePlots } from "../services/irrigationService.js";
import { getFarmerQuota, publishDraft } from "../services/quotaStore.js";
import { AppError } from "../utils/appError.js";
import { requireFarmer, requireManager } from "../middleware/requireManager.js";

export const irrigationRoutes = Router().post(
  "/optimize",
  requireManager,
  validateBody(irrigationOptimizationRequestSchema),
  optimizeIrrigationAllocations,
);

const publicationSchema = z.object({ approveEmergency: z.boolean().optional() }).strict();
const quotaQuery = irrigationOptimizationRequestSchema.pick({ poolId: true, day: true }).strict();

irrigationRoutes.post("/drafts/:draftId/publish", requireManager, validateBody(publicationSchema), (req, res) => {
  const { draftId } = req.params;
  if (typeof draftId !== "string") throw new AppError("Invalid draft ID", 400);
  const data = publishDraft(draftId, req.body.approveEmergency === true, eligiblePlots);
  res.json({ data, source: "synthetic" });
});

irrigationRoutes.get("/quotas/me", requireFarmer, (req, res) => {
  const query = quotaQuery.safeParse(req.query);
  if (!query.success) throw new AppError("Provide poolId and day", 400);
  const data = getFarmerQuota(res.locals.farmerId, query.data.poolId, query.data.day);
  res.set("Cache-Control", "private, no-store").json({ data, source: "synthetic" });
});
