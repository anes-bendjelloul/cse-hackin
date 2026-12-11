import { Router } from "express";
import { createCropRecommendations } from "../controllers/cropController.js";
import { validateBody } from "../middleware/validateBody.js";
import { cropRecommendationRequestSchema } from "../models/schemas.js";

export const cropRoutes = Router().post(
  "/recommend",
  validateBody(cropRecommendationRequestSchema),
  createCropRecommendations,
);
