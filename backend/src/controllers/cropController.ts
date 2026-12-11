import type { RequestHandler } from "express";
import type { CropRecommendationRequest } from "../models/schemas.js";
import { recommendCrops } from "../services/cropService.js";

export const createCropRecommendations: RequestHandler<
  object,
  unknown,
  CropRecommendationRequest
> = (req, res) => {
  res.json({
    data: recommendCrops(req.body, res.locals.user),
    source: "rule_based",
  });
};
