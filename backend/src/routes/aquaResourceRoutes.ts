import { Router } from "express";
import { z } from "zod";
import { randomBytes, randomUUID } from "node:crypto";
import {
  authenticate,
  requireManager,
  requirePool,
  type Principal,
} from "../middleware/requireManager.js";
import { db, transaction, audit, tokenHash } from "../services/aquaDatabase.js";
import { demandSummary, getPolicy } from "../services/aquaData.js";
import { AppError } from "../utils/appError.js";

export const aquaResourceRoutes = Router();
const id = z.string().trim().min(1).max(100);
const text = z.string().trim().min(1).max(500);
const number = z.number().finite().nonnegative().max(1e12);
const plotSchema = z
  .object({
    crop: text,
    areaHa: number,
    efficiency: z.number().positive().max(1),
    active: z.boolean().default(true),
  })
  .strict();
const daySchema = z.string().date();
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new AppError("Invalid request", 400, result.error.flatten());
  return result.data;
}
function param(value: unknown) {
  return parse(id, value);
}
function pool(user: Principal, value: unknown) {
  const poolId = param(value);
  requirePool(user, poolId);
  return poolId;
}
function touch(poolId: string) {
  db.prepare("UPDATE pools SET revision=revision+1 WHERE id=?").run(poolId);
}
function plot(user: Principal, value: unknown) {
  const row = db.prepare("SELECT * FROM plots WHERE id=?").get(param(value));
  if (!row) throw new AppError("Unknown plot", 404);
  requirePool(user, String(row.pool_id));
  if (user.role === "farmer" && row.farmer_id !== user.id)
    throw new AppError("Plot access denied", 403);
  return row;
}
function visibleUser(actor: Principal, target: string) {
  const row = db
    .prepare(
      `SELECT u.id,u.name,u.role,u.active FROM users u WHERE u.id=? AND
    EXISTS(SELECT 1 FROM members a JOIN members b ON a.pool_id=b.pool_id
    WHERE a.user_id=? AND b.user_id=u.id)`,
    )
    .get(target, actor.id);
  if (!row && target !== actor.id)
    throw new AppError("User access denied", 403);
  return row;
}

aquaResourceRoutes.get("/me", authenticate, (_req, res) =>
  res.json({ data: res.locals.user }),
);
aquaResourceRoutes.post("/credentials/rotate", authenticate, (_req, res) => {
  const token = randomBytes(32).toString("hex"),
    user = res.locals.user;
  transaction(() => {
    db.prepare("UPDATE users SET token_hash=? WHERE id=?").run(
      tokenHash(token),
      user.id,
    );
    audit(user.id, "credential.rotated", null, user.id);
  });
  res.set("Cache-Control", "no-store").json({ data: { token } });
});
aquaResourceRoutes.post("/credentials/revoke", authenticate, (_req, res) => {
  const user = res.locals.user;
  transaction(() => {
    db.prepare("UPDATE users SET token_hash=NULL WHERE id=?").run(user.id);
    audit(user.id, "credential.revoked", null, user.id);
  });
  res.status(204).end();
});
aquaResourceRoutes.get("/pools", authenticate, (_req, res) => {
  res.json({
    data: db
      .prepare(
        "SELECT p.* FROM pools p JOIN members m ON m.pool_id=p.id WHERE m.user_id=? ORDER BY p.id",
      )
      .all(res.locals.user.id),
  });
});
aquaResourceRoutes.post("/pools", requireManager, (req, res) => {
  const input = parse(z.object({ name: text }).strict(), req.body);
  const poolId = randomUUID(),
    user = res.locals.user;
  transaction(() => {
    db.prepare(
      "INSERT INTO pools(id,name,source) VALUES (?,?,'configured')",
    ).run(poolId, input.name);
    db.prepare("INSERT INTO members VALUES (?,?)").run(poolId, user.id);
    audit(user.id, "pool.created", poolId, poolId);
  });
  res.status(201).json({ data: { poolId, name: input.name } });
});
aquaResourceRoutes.get("/pools/:poolId/users", requireManager, (req, res) => {
  const poolId = pool(res.locals.user, req.params.poolId);
  res.json({
    data: db
      .prepare(
        "SELECT u.id,u.name,u.role,u.active FROM users u JOIN members m ON m.user_id=u.id WHERE m.pool_id=? ORDER BY u.id",
      )
      .all(poolId),
  });
});
aquaResourceRoutes.post("/pools/:poolId/users", requireManager, (req, res) => {
  const poolId = pool(res.locals.user, req.params.poolId);
  const input = parse(
    z.object({ name: text, role: z.enum(["farmer", "manager"]) }).strict(),
    req.body,
  );
  const userId = randomUUID(),
    token = randomBytes(32).toString("hex");
  transaction(() => {
    db.prepare(
      "INSERT INTO users(id,name,role,token_hash) VALUES (?,?,?,?)",
    ).run(userId, input.name, input.role, tokenHash(token));
    db.prepare("INSERT INTO members VALUES (?,?)").run(poolId, userId);
    audit(res.locals.user.id, "user.created", poolId, userId, {
      role: input.role,
    });
  });
  res
    .status(201)
    .set("Cache-Control", "no-store")
    .json({ data: { id: userId, ...input, token } });
});
// Managers can share a user they already manage with another pool they manage.
aquaResourceRoutes.post(
  "/pools/:poolId/members/:userId",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      target = param(req.params.userId);
    visibleUser(res.locals.user, target);
    transaction(() => {
      db.prepare("INSERT OR IGNORE INTO members VALUES (?,?)").run(
        poolId,
        target,
      );
      touch(poolId);
      audit(res.locals.user.id, "member.added", poolId, target);
    });
    res.status(204).end();
  },
);
aquaResourceRoutes.post(
  "/pools/:poolId/users/:userId/revoke",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      target = param(req.params.userId);
    const member = db
      .prepare(
        "SELECT u.role FROM users u JOIN members m ON m.user_id=u.id WHERE m.pool_id=? AND u.id=?",
      )
      .get(poolId, target);
    if (!member) throw new AppError("Unknown pool member", 404);
    if (member.role !== "farmer")
      throw new AppError("Managers rotate or revoke their own credential", 403);
    // Revocation is scoped to this pool. Other memberships remain valid.
    transaction(() => {
      db.prepare("DELETE FROM members WHERE pool_id=? AND user_id=?").run(
        poolId,
        target,
      );
      db.prepare(
        "UPDATE plots SET active=0 WHERE pool_id=? AND farmer_id=?",
      ).run(poolId, target);
      touch(poolId);
      audit(res.locals.user.id, "member.revoked", poolId, target);
    });
    res.status(204).end();
  },
);
aquaResourceRoutes.get("/pools/:poolId/plots", authenticate, (req, res) => {
  const user = res.locals.user,
    poolId = pool(user, req.params.poolId);
  const condition = user.role === "farmer" ? " AND farmer_id=?" : "";
  res.json({
    data: db
      .prepare(
        "SELECT id AS plotId,pool_id AS poolId,farmer_id AS farmerId,crop,area AS areaHa,efficiency,active FROM plots WHERE pool_id=?" +
          condition +
          " ORDER BY id",
      )
      .all(...(user.role === "farmer" ? [poolId, user.id] : [poolId]))
      .map((row) => ({ ...row, active: Boolean(row.active) })),
  });
});
aquaResourceRoutes.post("/pools/:poolId/plots", authenticate, (req, res) => {
  const user = res.locals.user,
    poolId = pool(user, req.params.poolId);
  const input = parse(
    plotSchema.extend({ farmerId: id.optional() }).strict(),
    req.body,
  );
  const farmerId = input.farmerId ?? user.id;
  if (user.role === "farmer" && farmerId !== user.id)
    throw new AppError("Plot owner must match caller", 403);
  const farmer = db
    .prepare(
      "SELECT u.id FROM users u JOIN members m ON m.user_id=u.id WHERE m.pool_id=? AND u.id=? AND u.role='farmer' AND u.active=1",
    )
    .get(poolId, farmerId);
  if (!farmer) throw new AppError("Owner must be a farmer in this pool", 400);
  const plotId = randomUUID();
  transaction(() => {
    db.prepare(
      "INSERT INTO plots(id,pool_id,farmer_id,crop,area,efficiency,active) VALUES (?,?,?,?,?,?,?)",
    ).run(
      plotId,
      poolId,
      farmerId,
      input.crop,
      input.areaHa,
      input.efficiency,
      Number(input.active),
    );
    touch(poolId);
    audit(user.id, "plot.created", poolId, plotId);
  });
  res.status(201).json({ data: { plotId, poolId, farmerId, ...input } });
});
aquaResourceRoutes.put("/plots/:plotId", authenticate, (req, res) => {
  const user = res.locals.user,
    row = plot(user, req.params.plotId),
    input = parse(plotSchema, req.body);
  transaction(() => {
    db.prepare(
      "UPDATE plots SET crop=?,area=?,efficiency=?,active=? WHERE id=?",
    ).run(
      input.crop,
      input.areaHa,
      input.efficiency,
      Number(input.active),
      row.id,
    );
    // Crop-specific daily coefficients must be supplied again after a crop change.
    if (row.crop !== input.crop) {
      if (
        db
          .prepare(
            "SELECT id FROM planting_history WHERE plot_id=? AND status='active'",
          )
          .get(row.id)
      )
        throw new AppError(
          "Complete the active planting before changing the crop",
          409,
        );

      db.prepare("DELETE FROM daily_inputs WHERE plot_id=?").run(row.id);
      db.prepare("DELETE FROM crop_plantings WHERE plot_id=?").run(row.id);
    }
    touch(String(row.pool_id));
    audit(user.id, "plot.updated", String(row.pool_id), String(row.id), input);
  });
  res.json({ data: { plotId: row.id, ...input } });
});
aquaResourceRoutes.put(
  "/plots/:plotId/demand/:day",
  requireManager,
  (req, res) => {
    const row = plot(res.locals.user, req.params.plotId),
      day = parse(daySchema, req.params.day);
    const input = parse(
      z
        .object({
          cropCoefficient: number,
          referenceEtMm: number,
          effectiveRainMm: number,
          source: text,
          assumptions: z.string().max(2000),
        })
        .strict(),
      req.body,
    );
    transaction(() => {
      db.prepare(
        `INSERT INTO daily_inputs VALUES (?,?,?,?,?,?,?) ON CONFLICT(plot_id,day) DO UPDATE SET
      kc=excluded.kc,et=excluded.et,rain=excluded.rain,source=excluded.source,assumptions=excluded.assumptions`,
      ).run(
        row.id,
        day,
        input.cropCoefficient,
        input.referenceEtMm,
        input.effectiveRainMm,
        input.source,
        input.assumptions,
      );
      touch(String(row.pool_id));
      audit(
        res.locals.user.id,
        "demand.updated",
        String(row.pool_id),
        String(row.id),
        { day, ...input },
      );
    });
    res.json({ data: input });
  },
);
aquaResourceRoutes.get(
  "/pools/:poolId/demand/:day",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      day = parse(daySchema, req.params.day);
    res.json({ data: demandSummary(poolId, day) });
  },
);
const policySchema = z
  .object({
    availableWaterM3: number,
    minimumCoverage: z.number().min(0).max(1),
    priorities: z.record(id, z.number().finite().positive().max(1e6)),
  })
  .strict();
aquaResourceRoutes.put(
  "/pools/:poolId/policies/:day",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      day = parse(daySchema, req.params.day);
    const input = parse(policySchema, req.body);
    transaction(() => {
      const ids = db
        .prepare(
          "SELECT id FROM plots WHERE pool_id=? AND active=1 AND crop<>'fallow'",
        )
        .all(poolId)
        .map((row) => String(row.id));
      if (
        ids.length !== Object.keys(input.priorities).length ||
        ids.some((id) => !Object.hasOwn(input.priorities, id))
      )
        throw new AppError(
          "Provide a priority for each active plot in this pool",
          400,
        );
      db.prepare(
        `INSERT INTO policies(pool_id,day,water,alpha,priorities) VALUES (?,?,?,?,?)
      ON CONFLICT(pool_id,day) DO UPDATE SET water=excluded.water,alpha=excluded.alpha,
      priorities=excluded.priorities,revision=policies.revision+1`,
      ).run(
        poolId,
        day,
        input.availableWaterM3,
        input.minimumCoverage,
        JSON.stringify(input.priorities),
      );
      audit(res.locals.user.id, "policy.updated", poolId, day, input);
    });
    res.json({ data: getPolicy(poolId, day) });
  },
);
aquaResourceRoutes.get(
  "/pools/:poolId/policies/:day",
  requireManager,
  (req, res) => {
    res.json({
      data: getPolicy(
        pool(res.locals.user, req.params.poolId),
        parse(daySchema, req.params.day),
      ),
    });
  },
);
aquaResourceRoutes.get("/pools/:poolId/audit", requireManager, (req, res) => {
  const poolId = pool(res.locals.user, req.params.poolId);
  const query = parse(
    z
      .object({ before: z.coerce.number().int().positive().optional() })
      .strict(),
    req.query,
  );
  res.json({
    data: db
      .prepare(
        "SELECT * FROM audit WHERE pool_id=? AND id<? ORDER BY id DESC LIMIT 100",
      )
      .all(poolId, query.before ?? Number.MAX_SAFE_INTEGER)
      .map((row) => ({ ...row, details: JSON.parse(String(row.details)) })),
  });
});

aquaResourceRoutes.post(
  "/pools/:poolId/users/:userId/credential",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      target = param(req.params.userId);
    const member = db
      .prepare(
        "SELECT u.role FROM users u JOIN members m ON m.user_id=u.id WHERE m.pool_id=? AND u.id=?",
      )
      .get(poolId, target);
    if (!member || member.role !== "farmer")
      throw new AppError("Farmer membership required", 403);
    const unmanaged = db
      .prepare(
        `SELECT 1 FROM members target WHERE target.user_id=? AND NOT EXISTS
    (SELECT 1 FROM members manager WHERE manager.pool_id=target.pool_id AND manager.user_id=?)`,
      )
      .get(target, res.locals.user.id);
    if (unmanaged)
      throw new AppError(
        "Credential recovery requires a manager assigned to all of this farmer's pools",
        403,
      );
    const token = randomBytes(32).toString("hex");
    transaction(() => {
      db.prepare("UPDATE users SET token_hash=? WHERE id=?").run(
        tokenHash(token),
        target,
      );
      audit(res.locals.user.id, "credential.issued", poolId, target);
    });
    res.set("Cache-Control", "no-store").json({ data: { token } });
  },
);
aquaResourceRoutes.get(
  "/pools/:poolId/publications/:day",
  requireManager,
  (req, res) => {
    const poolId = pool(res.locals.user, req.params.poolId),
      day = parse(daySchema, req.params.day);
    const row = db
      .prepare(
        "SELECT * FROM drafts WHERE pool=? AND day=? AND published IS NOT NULL ORDER BY rowid DESC LIMIT 1",
      )
      .get(poolId, day);
    res.json({
      data: row
        ? {
            draftId: row.id,
            plan: JSON.parse(String(row.plan)),
            publishedAt: row.published,
            publishedBy: row.published_by,
            emergencyApproved: Boolean(row.emergency_approved),
          }
        : null,
    });
  },
);

aquaResourceRoutes.put("/pools/:poolId", requireManager, (req, res) => {
  const poolId = pool(res.locals.user, req.params.poolId);
  const input = parse(z.object({ name: text }).strict(), req.body);
  transaction(() => {
    db.prepare("UPDATE pools SET name=? WHERE id=?").run(input.name, poolId);
    audit(res.locals.user.id, "pool.updated", poolId, poolId, input);
  });
  res.json({ data: { poolId, ...input } });
});
