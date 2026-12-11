import { climateRoutes } from "./climateRoutes.js";
import { Router } from "express";
import { cropRoutes } from "./cropRoutes.js";
import { farmRoutes } from "./farmRoutes.js";
import { healthRoutes } from "./healthRoutes.js";
import { irrigationRoutes } from "./irrigationRoutes.js";
import { monitoringRoutes } from "./monitoringRoutes.js";

export const apiRoutes = Router()
  .use("/health", healthRoutes)
  .use("/farms", farmRoutes)
  .use("/crops", cropRoutes)
  .use("/climate", climateRoutes)
  .use("/irrigation", irrigationRoutes)
  .use("/monitoring", monitoringRoutes);
