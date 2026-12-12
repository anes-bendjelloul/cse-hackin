import type { RequestHandler } from "express";
import { z } from "zod";
import type { MonitoringService } from "../services/monitoringService.js";
import { monitoringService } from "../services/monitoringService.js";
import { AppError } from "../utils/appError.js";

export interface MonitoringController {
  getNDVI: RequestHandler;
  getRegions: RequestHandler;
  compareNDVI: RequestHandler;
  getStatus: RequestHandler;
  refreshNDVI: RequestHandler;
}

const regionSchema = z.string().trim().min(1, "region must not be empty");
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must use YYYY-MM-DD format")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, "date must be a real calendar date");

const ndviQuerySchema = z
  .object({
    region: regionSchema,
    date: dateSchema.optional(),
  })
  .strict();
const regionsQuerySchema = z.object({}).strict();
const compareQuerySchema = z
  .object({
    region: regionSchema,
    from: dateSchema,
    to: dateSchema,
  })
  .strict();
export const refreshBodySchema = z
  .object({
    region: regionSchema,
    date: dateSchema.optional(),
  })
  .strict();

function query<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(
      "Invalid query parameters",
      400,
      parsed.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    );
  }
  return parsed.data;
}

export function createMonitoringController(
  service: MonitoringService,
): MonitoringController {
  return {
    getNDVI: async (req, res, next) => {
      try {
        const { region, date } = query(ndviQuerySchema, req.query);
        res.json(await service.getNDVI(region, date));
      } catch (error) {
        next(error);
      }
    },
    getRegions: (req, res) => {
      query(regionsQuerySchema, req.query);
      res.json(service.listRegions());
    },
    compareNDVI: async (req, res, next) => {
      try {
        const { region, from, to } = query(compareQuerySchema, req.query);
        res.json(await service.compareNDVI(region, from, to));
      } catch (error) {
        next(error);
      }
    },
    getStatus: (req, res) => {
      query(regionsQuerySchema, req.query);
      res.json(service.getStatus());
    },
    refreshNDVI: async (req, res, next) => {
      try {
        const { region, date } = query(refreshBodySchema, req.body);
        res.json(await service.refreshNDVI(region, date));
      } catch (error) {
        next(error);
      }
    },
  };
}

export const monitoringController =
  createMonitoringController(monitoringService);
