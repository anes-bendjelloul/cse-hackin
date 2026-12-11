import { Router } from "express";
import { getNDVI } from "../controllers/monitoringController.js";

export const monitoringRoutes = Router().get("/ndvi", getNDVI);
