import { Router } from "express";
import {
  monitoringController,
  refreshBodySchema,
  type MonitoringController,
} from "../controllers/monitoringController.js";
import { validateBody } from "../middleware/validateBody.js";

export function createMonitoringRoutes(
  controller: MonitoringController = monitoringController,
) {
  return Router()
    .get("/ndvi/status", controller.getStatus)
    .post("/ndvi/refresh", validateBody(refreshBodySchema), controller.refreshNDVI)
    .get("/ndvi/regions", controller.getRegions)
    .get("/ndvi/compare", controller.compareNDVI)
    .get("/ndvi", controller.getNDVI);
}

export const monitoringRoutes = createMonitoringRoutes();
