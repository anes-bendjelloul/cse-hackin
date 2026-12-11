import type { RequestHandler } from "express";
import type { IrrigationOptimizationRequest } from "../models/schemas.js";
import { requirePool } from "../middleware/requireManager.js";
import { db } from "../services/aquaDatabase.js";
import { optimizeIrrigation } from "../services/irrigationService.js";

export const optimizeIrrigationAllocations: RequestHandler<
  object,
  unknown,
  IrrigationOptimizationRequest
> = (req, res) => {
  requirePool(res.locals.user, req.body.poolId);
  res.json({
    data: optimizeIrrigation(req.body, res.locals.user.id),
    source: db
      .prepare("SELECT source FROM pools WHERE id=?")
      .get(req.body.poolId)?.source,
  });
};
