import { Router } from "express";
import { z } from "zod";
import { authenticate, requireManager } from "../middleware/requireManager.js";
import { validateBody } from "../middleware/validateBody.js";
import { accessiblePlot } from "../services/cropService.js";
import { db, transaction, audit } from "../services/aquaDatabase.js";
import {
  locationOf,
  fetchOpenMeteo,
  saveWeather,
  storedWeather,
  weatherDaySchema,
  seasonalScenario,
  generateDailyDemand,
} from "../services/climateService.js";
import { AppError } from "../utils/appError.js";
export const climateRoutes = Router();
climateRoutes.use(authenticate, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
function id(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 100)
    throw new AppError("Invalid identifier", 400);
  return value;
}
const source = z.string().trim().min(1).max(2000);
const period = { periodStart: z.string().date(), periodEnd: z.string().date() };
const model = z
  .object({
    weatherId: z.string().uuid(),
    effectiveRainFraction: z.number().finite().min(0).max(1),
    assumptions: source,
  })
  .strict();
climateRoutes.put(
  "/plots/:plotId/location",
  validateBody(
    z
      .object({
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
      })
      .strict(),
  ),
  (req, res) => {
    const plotId = id(req.params.plotId),
      user = res.locals.user;
    transaction(() => {
      const plot = accessiblePlot(user, plotId);
      db.prepare(
        "INSERT INTO plot_locations VALUES (?,?,?) ON CONFLICT(plot_id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude",
      ).run(plotId, req.body.latitude, req.body.longitude);
      db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
        plot.pool_id,
      );
      audit(
        user.id,
        "plot.location.updated",
        String(plot.pool_id),
        plotId,
        req.body,
      );
    });
    res.json({ data: { plotId, ...req.body } });
  },
);
climateRoutes.post(
  "/plots/:plotId/weather/import",
  validateBody(
    z
      .object({
        ...period,
        kind: z.enum(["historical", "forecast", "historical_analogue"]),
        referenceStart: z.string().date().optional(),
      })
      .strict(),
  ),
  async (req, res, next) => {
    try {
      const plotId = id(req.params.plotId);
      accessiblePlot(res.locals.user, plotId);
      const location = locationOf(plotId);
      const data = await fetchOpenMeteo(
        location,
        req.body.periodStart,
        req.body.periodEnd,
        req.body.kind,
        req.body.referenceStart,
      );
      res
        .status(201)
        .json({ data: saveWeather(res.locals.user, plotId, data, location) });
    } catch (error) {
      next(error);
    }
  },
);
climateRoutes.post(
  "/plots/:plotId/weather",
  validateBody(
    z
      .object({
        ...period,
        source,
        days: z.array(weatherDaySchema).min(1).max(366),
      })
      .strict(),
  ),
  (req, res) => {
    const plotId = id(req.params.plotId);
    accessiblePlot(res.locals.user, plotId);
    res
      .status(201)
      .json({
        data: saveWeather(
          res.locals.user,
          plotId,
          { ...req.body, kind: "manual" },
          locationOf(plotId),
        ),
      });
  },
);
climateRoutes.get("/plots/:plotId/weather/:weatherId", (req, res) => {
  const { row, data } = storedWeather(
    res.locals.user,
    id(req.params.plotId),
    id(req.params.weatherId),
  );
  res.json({ data: { weatherId: row.id, createdAt: row.created_at, ...data } });
});
climateRoutes.post(
  "/plots/:plotId/seasonal-estimates",
  validateBody(model),
  (req, res) => {
    res
      .status(201)
      .json({
        data: seasonalScenario(
          res.locals.user,
          id(req.params.plotId),
          req.body.weatherId,
          req.body.effectiveRainFraction,
          req.body.assumptions,
        ),
      });
  },
);
climateRoutes.post(
  "/plots/:plotId/demand/generate",
  requireManager,
  validateBody(model.extend({ overwrite: z.boolean().default(false) })),
  (req, res) => {
    res.json({
      data: generateDailyDemand(
        res.locals.user,
        id(req.params.plotId),
        req.body.weatherId,
        req.body.effectiveRainFraction,
        req.body.assumptions,
        req.body.overwrite,
      ),
    });
  },
);
