import { randomUUID } from "node:crypto";
import { db, transaction, audit } from "./aquaDatabase.js";
import { accessiblePlot, getAssessment } from "./cropService.js";
import { type Principal } from "../middleware/requireManager.js";
import {
  stageProfiles,
  stageVersion,
  stageSource,
  stageAt,
} from "./cropStages.js";
import { AppError } from "../utils/appError.js";

// Preserve pre-lifecycle active planting records. This runs only once.
transaction(() => {
  if (
    db
      .prepare("SELECT name FROM migrations WHERE name='planting-history-v1'")
      .get()
  )
    return;
  for (const row of db.prepare("SELECT * FROM crop_plantings").all()) {
    if (!stageProfiles[String(row.crop_id)]) continue;
    const future =
      String(row.planting_date) > new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    db.prepare(
      "INSERT OR IGNORE INTO planting_history VALUES (?,?,?,?,?,?,?,?,NULL,?)",
    ).run(
      "legacy-" + row.plot_id,
      row.plot_id,
      row.crop_id,
      row.planting_date,
      row.assessment_id,
      future ? "planned" : "active",
      now,
      future ? null : now,
      JSON.stringify({
        ...stageProfiles[String(row.crop_id)],
        version: stageVersion,
        source: stageSource,
        assumptions: "Migrated planting; generic schedule requires review",
      }),
    );
    if (future) {
      const assessment = db
        .prepare("SELECT snapshot,selection FROM crop_assessments WHERE id=?")
        .get(row.assessment_id);
      const saved = assessment ? JSON.parse(String(assessment.snapshot)) : null;
      const previousCrop = saved?.plot?.crop;
      if (typeof previousCrop === "string") {
        db.prepare("UPDATE plots SET crop=? WHERE id=? AND crop=?").run(
          previousCrop,
          row.plot_id,
          row.crop_id,
        );
      }
      db.prepare("DELETE FROM crop_plantings WHERE plot_id=?").run(row.plot_id);
      db.prepare(
        "UPDATE pools SET revision=revision+1 WHERE id=(SELECT pool_id FROM plots WHERE id=?)",
      ).run(row.plot_id);
      if (assessment?.selection) {
        const receipt = {
          ...JSON.parse(String(assessment.selection)),
          plantingId: "legacy-" + row.plot_id,
          status: "planned",
        };
        db.prepare("UPDATE crop_assessments SET selection=? WHERE id=?").run(
          JSON.stringify(receipt),
          row.assessment_id,
        );
      }
    }
  }
  db.prepare("INSERT INTO migrations VALUES ('planting-history-v1')").run();
});
export function plantingRecord(user: Principal, id: string) {
  const row = db.prepare("SELECT * FROM planting_history WHERE id=?").get(id);
  if (!row) throw new AppError("Unknown planting", 404);
  const plot = accessiblePlot(user, String(row.plot_id));
  return { row, plot };
}
function owner(user: Principal, plot: ReturnType<typeof accessiblePlot>) {
  if (user.role !== "farmer" || user.id !== plot.farmer_id)
    throw new AppError("Plot owner action required", 403);
}
export function activatePlanting(user: Principal, id: string) {
  return transaction(() => {
    const { row, plot } = plantingRecord(user, id);
    owner(user, plot);
    if (row.status === "active")
      return {
        plantingId: id,
        status: "active",
        activatedAt: row.activated_at,
      };
    if (row.status !== "planned" || !plot.active)
      throw new AppError("Planting must be planned on an active plot", 409);
    const today = new Date().toISOString().slice(0, 10);
    if (String(row.planting_date) > today)
      throw new AppError("Future planting cannot be activated yet", 409);
    if (row.assessment_id) {
      const { row: assessment } = getAssessment(
        String(row.assessment_id),
        user,
      );
      const saved = JSON.parse(String(assessment.snapshot));
      const current =
        db
          .prepare("SELECT * FROM plot_conditions WHERE plot_id=?")
          .get(plot.id) ?? null;
      if (
        JSON.stringify(saved.plot) !== JSON.stringify(plot) ||
        JSON.stringify(saved.conditions) !== JSON.stringify(current)
      )
        throw new AppError(
          "Plot or conditions changed since planning. Reassess before activation.",
          409,
        );
    }
    const previous = db
      .prepare(
        "SELECT * FROM planting_history WHERE plot_id=? AND status='active'",
      )
      .get(plot.id);
    if (previous && String(previous.planting_date) >= String(row.planting_date))
      throw new AppError(
        "Replacement planting must start after the current planting",
        409,
      );
    const now = new Date().toISOString();
    db.prepare(
      "UPDATE planting_history SET status='completed',ended_at=? WHERE plot_id=? AND status='active'",
    ).run(row.planting_date, plot.id);
    db.prepare(
      "UPDATE planting_history SET status='active',activated_at=? WHERE id=?",
    ).run(now, id);
    db.prepare("UPDATE plots SET crop=? WHERE id=?").run(row.crop_id, plot.id);
    db.prepare("DELETE FROM daily_inputs WHERE plot_id=? AND day>=?").run(
      plot.id,
      row.planting_date,
    );
    db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
      plot.pool_id,
    );
    db.prepare(
      "INSERT INTO crop_plantings VALUES (?,?,?,?) ON CONFLICT(plot_id) DO UPDATE SET crop_id=excluded.crop_id,planting_date=excluded.planting_date,assessment_id=excluded.assessment_id",
    ).run(plot.id, row.crop_id, row.planting_date, row.assessment_id ?? id);
    audit(user.id, "planting.activated", String(plot.pool_id), id);
    return { plantingId: id, status: "active", activatedAt: now };
  });
}
export function establishPlanting(
  user: Principal,
  plotId: string,
  day: string,
  acknowledge: boolean,
) {
  return transaction(() => {
    const plot = accessiblePlot(user, plotId);
    owner(user, plot);
    if (!acknowledge || day > new Date().toISOString().slice(0, 10))
      throw new AppError(
        "Acknowledge an existing planting on or before today",
        409,
      );
    if (!plot.active || !stageProfiles[String(plot.crop)])
      throw new AppError("Active plot with a supported crop required", 409);
    if (
      db
        .prepare(
          "SELECT id FROM planting_history WHERE plot_id=? AND status='active'",
        )
        .get(plotId)
    )
      throw new AppError("Plot already has an active planting", 409);
    const id = randomUUID(),
      now = new Date().toISOString();
    const schedule = {
      ...stageProfiles[String(plot.crop)],
      version: stageVersion,
      source: stageSource,
      assumptions: "Generic sown-crop schedule acknowledged by owner",
    };
    db.prepare(
      "INSERT INTO planting_history VALUES (?,?,?,?,NULL,'active',?,?,NULL,?)",
    ).run(id, plotId, plot.crop, day, now, now, JSON.stringify(schedule));
    db.prepare(
      "INSERT INTO crop_plantings VALUES (?,?,?,?) ON CONFLICT(plot_id) DO UPDATE SET crop_id=excluded.crop_id,planting_date=excluded.planting_date,assessment_id=excluded.assessment_id",
    ).run(plotId, plot.crop, day, id);
    db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
      plot.pool_id,
    );
    audit(user.id, "planting.established", String(plot.pool_id), id);
    return { plantingId: id, status: "active" };
  });
}
export function endPlanting(
  user: Principal,
  id: string,
  action: "cancel" | "complete",
) {
  return transaction(() => {
    const { row, plot } = plantingRecord(user, id);
    owner(user, plot);
    const target = action === "cancel" ? "cancelled" : "completed";
    if (row.status === target) return { plantingId: id, status: target };
    if (row.status !== (action === "cancel" ? "planned" : "active"))
      throw new AppError("Invalid planting transition", 409);
    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      "UPDATE planting_history SET status=?,ended_at=? WHERE id=?",
    ).run(target, today, id);
    if (action === "complete") {
      db.prepare("DELETE FROM crop_plantings WHERE plot_id=?").run(plot.id);
      db.prepare("UPDATE plots SET crop='fallow' WHERE id=?").run(plot.id);
      db.prepare("DELETE FROM daily_inputs WHERE plot_id=? AND day>=?").run(
        plot.id,
        today,
      );
      db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(
        plot.pool_id,
      );
    }
    audit(user.id, "planting." + target, String(plot.pool_id), id);
    return { plantingId: id, status: target };
  });
}
export function activeStage(plotId: string, day: string) {
  const row = db
    .prepare(
      "SELECT * FROM planting_history WHERE plot_id=? AND status='active'",
    )
    .get(plotId);
  if (!row)
    throw new AppError("Register or activate the plot's planting first", 422);
  return {
    planting: row,
    ...stageAt(
      String(row.crop_id),
      String(row.planting_date),
      day,
      JSON.parse(String(row.schedule)),
    ),
  };
}
