import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  activatePlanting,
  establishPlanting,
  endPlanting,
  activeStage,
} from "../services/plantingService.js";
import { Router } from "express";
import { createCropRecommendations } from "../controllers/cropController.js";
import { validateBody } from "../middleware/validateBody.js";
import { requireManager, authenticate } from "../middleware/requireManager.js";
import {
  cropRequestSchema,
  plotConditionsSchema,
  cropSelectionSchema,
} from "../models/cropSchemas.js";
import {
  accessiblePlot,
  saveConditions,
  getAssessment,
  selectCrop,
} from "../services/cropService.js";
import { cropCatalog, cropModelVersion } from "../services/cropCatalog.js";
import { db, transaction, audit } from "../services/aquaDatabase.js";
import { AppError } from "../utils/appError.js";

export const cropRoutes = Router();
cropRoutes.use(authenticate, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
function id(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 100)
    throw new AppError("Invalid identifier", 400);
  return value;
}
cropRoutes.get("/catalog", (_req, res) =>
  res.json({ data: cropCatalog, modelVersion: cropModelVersion }),
);
cropRoutes.put(
  "/plots/:plotId/conditions",
  validateBody(plotConditionsSchema),
  (req, res) => {
    res.json({
      data: saveConditions(res.locals.user, id(req.params.plotId), req.body),
    });
  },
);
cropRoutes.get("/plots/:plotId/conditions", (req, res) => {
  const plotId = id(req.params.plotId);
  accessiblePlot(res.locals.user, plotId);
  const row = db
    .prepare("SELECT revision,data FROM plot_conditions WHERE plot_id=?")
    .get(plotId);
  res.json({
    data: row
      ? { revision: row.revision, ...JSON.parse(String(row.data)) }
      : null,
  });
});
cropRoutes.post(
  "/recommend",
  validateBody(cropRequestSchema),
  createCropRecommendations,
);
cropRoutes.get("/assessments/:assessmentId", (req, res) => {
  const { row, result } = getAssessment(
    id(req.params.assessmentId),
    res.locals.user,
  );
  res.json({
    data: {
      ...result,
      snapshot: JSON.parse(String(row.snapshot)),
      selection: row.selection ? JSON.parse(String(row.selection)) : null,
    },
  });
});
cropRoutes.post(
  "/assessments/:assessmentId/select",
  validateBody(cropSelectionSchema),
  (req, res) => {
    res.json({
      data: selectCrop(
        id(req.params.assessmentId),
        req.body.cropId,
        req.body.acknowledgeLimitations,
        res.locals.user,
      ),
    });
  },
);

cropRoutes.get("/plots/:plotId/planting", (req, res) => {
  const plotId = id(req.params.plotId);
  accessiblePlot(res.locals.user, plotId);
  res.json({
    data:
      db
        .prepare(
          "SELECT crop_id AS cropId,planting_date AS plantingDate,assessment_id AS assessmentId FROM crop_plantings WHERE plot_id=?",
        )
        .get(plotId) ?? null,
  });
});

cropRoutes.get("/plots/:plotId/assessments", (req, res) => {
  const plotId = id(req.params.plotId);
  accessiblePlot(res.locals.user, plotId);
  const query = z
    .object({
      before: z.coerce.number().int().positive().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict()
    .safeParse(req.query);
  if (!query.success) throw new AppError("Invalid history pagination", 400);
  const rows = db
    .prepare(
      "SELECT rowid AS cursor,id AS assessmentId,created_at AS createdAt,selection,result FROM crop_assessments WHERE plot_id=? AND rowid<? ORDER BY rowid DESC LIMIT ?",
    )
    .all(
      plotId,
      query.data.before ?? Number.MAX_SAFE_INTEGER,
      query.data.limit,
    );
  res.json({
    data: rows.map((row) => ({
      cursor: row.cursor,
      assessmentId: row.assessmentId,
      createdAt: row.createdAt,
      plantingDate: JSON.parse(String(row.result)).plantingDate,
      modelVersion: JSON.parse(String(row.result)).modelVersion,
      selection: row.selection ? JSON.parse(String(row.selection)) : null,
    })),
    nextCursor: rows.length === query.data.limit ? rows.at(-1)?.cursor : null,
  });
});
cropRoutes.get("/plots/:plotId/plantings", (req, res) => {
  const plotId = id(req.params.plotId);
  accessiblePlot(res.locals.user, plotId);
  res.json({
    data: db
      .prepare(
        "SELECT * FROM planting_history WHERE plot_id=? ORDER BY created_at DESC,id",
      )
      .all(plotId)
      .map((row) => ({ ...row, schedule: JSON.parse(String(row.schedule)) })),
  });
});
cropRoutes.post(
  "/plantings/:plantingId/activate",
  validateBody(z.object({}).strict()),
  (req, res) => {
    res.json({
      data: activatePlanting(res.locals.user, id(req.params.plantingId)),
    });
  },
);
cropRoutes.post(
  "/plantings/:plantingId/cancel",
  validateBody(z.object({}).strict()),
  (req, res) => {
    res.json({
      data: endPlanting(res.locals.user, id(req.params.plantingId), "cancel"),
    });
  },
);
cropRoutes.post(
  "/plantings/:plantingId/complete",
  validateBody(z.object({}).strict()),
  (req, res) => {
    res.json({
      data: endPlanting(res.locals.user, id(req.params.plantingId), "complete"),
    });
  },
);
cropRoutes.post(
  "/plots/:plotId/planting/establish",
  validateBody(
    z
      .object({
        plantingDate: z.string().date(),
        acknowledgeAssumptions: z.boolean(),
      })
      .strict(),
  ),
  (req, res) => {
    res.json({
      data: establishPlanting(
        res.locals.user,
        id(req.params.plotId),
        req.body.plantingDate,
        req.body.acknowledgeAssumptions,
      ),
    });
  },
);
cropRoutes.get("/plots/:plotId/stage/:day", (req, res) => {
  const plotId = id(req.params.plotId);
  accessiblePlot(res.locals.user, plotId);
  const date = z.string().date().safeParse(req.params.day);
  if (!date.success) throw new AppError("Invalid day", 400);
  const result = activeStage(plotId, date.data);
  res.json({
    data: {
      stage: result.stage,
      cropCoefficient: result.cropCoefficient,
      ageDays: result.ageDays,
      plantingId: result.planting.id,
    },
  });
});

cropRoutes.put(
  "/plantings/:plantingId/schedule",
  requireManager,
  validateBody(
    z
      .object({
        days: z.array(z.number().int().positive().max(366)).length(4),
        kc: z.array(z.number().finite().nonnegative().max(3)).length(4),
        source: z.string().trim().min(1).max(1000),
        assumptions: z.string().trim().min(1).max(2000),
      })
      .strict()
      .refine(
        (v) => v.days.reduce((a, b) => a + b, 0) <= 366,
        "Stage schedule must be at most 366 days",
      ),
  ),
  (req, res) => {
    const plantingId = id(req.params.plantingId);
    const data = transaction(() => {
      const row = db
        .prepare("SELECT * FROM planting_history WHERE id=?")
        .get(plantingId);
      if (!row) throw new AppError("Unknown planting", 404);
      const plot = accessiblePlot(res.locals.user, String(row.plot_id));
      if (row.status !== "planned" && row.status !== "active")
        throw new AppError("Closed planting cannot be edited", 409);
      const schedule = { ...req.body, version: randomUUID() };
      db.prepare("UPDATE planting_history SET schedule=? WHERE id=?").run(
        JSON.stringify(schedule),
        plantingId,
      );
      if (row.status === "active") {
        db.prepare("DELETE FROM daily_inputs WHERE plot_id=? AND day>=?").run(
          plot.id,
          row.planting_date,
        );
        db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
          plot.pool_id,
        );
      }
      audit(
        res.locals.user.id,
        "planting.schedule.updated",
        String(plot.pool_id),
        plantingId,
        schedule,
      );
      return { plantingId, schedule };
    });
    res.json({ data });
  },
);
