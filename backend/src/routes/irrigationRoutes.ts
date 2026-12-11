import { Router } from "express";
import { optimizeIrrigationAllocations } from "../controllers/irrigationController.js";
import { validateBody } from "../middleware/validateBody.js";
import { irrigationOptimizationRequestSchema } from "../models/schemas.js";

import { requireManager } from "../middleware/requireManager.js";

export const irrigationRoutes = Router().post(
  "/optimize",
  requireManager,
  validateBody(irrigationOptimizationRequestSchema),
  optimizeIrrigationAllocations,
);
