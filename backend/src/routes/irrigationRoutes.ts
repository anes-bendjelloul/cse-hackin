import { Router } from "express";
import { optimizeIrrigationAllocations } from "../controllers/irrigationController.js";
import { validateBody } from "../middleware/validateBody.js";
import { irrigationOptimizationRequestSchema } from "../models/schemas.js";

export const irrigationRoutes = Router().post(
  "/optimize",
  validateBody(irrigationOptimizationRequestSchema),
  optimizeIrrigationAllocations,
);
