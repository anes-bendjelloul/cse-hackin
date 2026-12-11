import { z } from "zod";
const date = z.string().date();
const source = z.string().trim().min(1).max(1000);
const period = { periodStart: date, periodEnd: date };
const cropId = z.enum(["tomato", "potato", "wheat"]);
export const plotConditionsSchema = z
  .object({
    region: z.string().trim().min(1).max(100),
    soilType: z.string().trim().min(1).max(100).optional(),
    soilPh: z.number().finite().min(0).max(14).optional(),
    drainage: z.enum(["well_drained", "waterlogged", "unknown"]).optional(),
    observedAt: date,
    source,
    assumptions: z.string().max(2000),
    plantingWindows: z
      .array(
        z
          .object({ cropId, start: date, end: date, source })
          .strict()
          .refine((v) => v.end >= v.start, "Window end must follow start"),
      )
      .max(100),
  })
  .strict();
const waterVolume = z
  .object({
    ...period,
    scope: z.literal("plot"),
    volumeM3: z.number().finite().nonnegative().max(1e12),
    boundary: z.literal("gross_irrigation"),
    source,
  })
  .strict()
  .refine((v) => v.periodEnd >= v.periodStart, "Period end must follow start");
export const cropRequestSchema = z
  .object({
    plotId: z.string().min(1).max(100),
    scenarioId: z.string().uuid().optional(),
    plantingDate: date,
    assessmentEnd: date,
    climate: z
      .object({
        ...period,
        meanTemperatureC: z.number().finite().min(-80).max(70),
        source,
      })
      .strict()
      .refine(
        (v) => v.periodEnd >= v.periodStart,
        "Period end must follow start",
      )
      .optional(),
    waterAvailability: waterVolume.optional(),
    waterDemandEstimates: z
      .array(
        z
          .object({
            cropId,
            ...period,
            scope: z.literal("plot"),
            volumeM3: z.number().finite().nonnegative().max(1e12),
            boundary: z.literal("gross_irrigation"),
            source,
          })
          .strict()
          .refine(
            (v) => v.periodEnd >= v.periodStart,
            "Period end must follow start",
          ),
      )
      .max(3)
      .optional(),
  })
  .strict()
  .refine(
    (v) => v.assessmentEnd > v.plantingDate,
    "Assessment end must follow planting date",
  )
  .refine(
    (v) =>
      new Set(v.waterDemandEstimates?.map((e) => e.cropId)).size ===
      (v.waterDemandEstimates?.length ?? 0),
    "Provide one demand estimate per crop",
  );
export type CropRequest = z.infer<typeof cropRequestSchema>;
export type PlotConditions = z.infer<typeof plotConditionsSchema>;
export const cropSelectionSchema = z
  .object({ cropId, acknowledgeLimitations: z.boolean().default(false) })
  .strict();
