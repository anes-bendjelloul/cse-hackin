import type { RequestHandler } from "express";
import type { IrrigationOptimizationRequest } from "../models/schemas.js";
import { optimizeIrrigation } from "../services/irrigationService.js";

export const optimizeIrrigationAllocations: RequestHandler<
  object,
  unknown,
  IrrigationOptimizationRequest
> = (req, res) => {
  res.json({
    data: optimizeIrrigation(req.body),
    source: "synthetic",
  });
};
