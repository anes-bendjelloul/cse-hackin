import { Router } from "express";
import { createCropRecommendations } from "../controllers/cropController.js";
import { validateBody } from "../middleware/validateBody.js";
import { authenticate } from "../middleware/requireManager.js";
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
import { db } from "../services/aquaDatabase.js";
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
