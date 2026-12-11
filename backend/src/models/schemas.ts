import { z } from "zod";

export const cropRecommendationRequestSchema = z.object({
  region: z.string().trim().min(1),
  soilType: z.string().trim().min(1),
  availableWaterM3: z.number().finite().nonnegative(),
});

export const irrigationOptimizationRequestSchema = z.object({
  allocations: z.array(
    z.object({
      farmId: z.string().trim().min(1),
      crop: z.string().trim().min(1),
      requestedWaterM3: z.number().finite().nonnegative(),
      priority: z.number().int().nonnegative(),
    }),
  ),
});

export type CropRecommendationRequest = z.infer<
  typeof cropRecommendationRequestSchema
>;
export type IrrigationOptimizationRequest = z.infer<
  typeof irrigationOptimizationRequestSchema
>;
