import { z } from "zod";

export const cropRecommendationRequestSchema = z.object({
  region: z.string().trim().min(1),
  soilType: z.string().trim().min(1),
  availableWaterM3: z.number().finite().nonnegative(),
});

export const irrigationOptimizationRequestSchema = z
  .object({
    poolId: z.string().trim().min(1),
    day: z.string().date(),
    availableWaterM3: z.number().finite().nonnegative().optional(),
    minimumCoverage: z.number().finite().min(0).max(1).optional(),
  })
  .strict();

export type CropRecommendationRequest = z.infer<
  typeof cropRecommendationRequestSchema
>;
export type IrrigationOptimizationRequest = z.infer<
  typeof irrigationOptimizationRequestSchema
>;
