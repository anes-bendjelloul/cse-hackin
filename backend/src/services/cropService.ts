import type { CropRecommendation } from "@dzagri/shared";
import type { CropRecommendationRequest } from "../models/schemas.js";

export function recommendCrops(
  _input: CropRecommendationRequest,
): CropRecommendation[] {
  return [
    {
      crop: "Demo crop",
      suitabilityScore: 0,
      reasons: ["Placeholder recommendation; no analysis has been performed."],
    },
  ];
}
