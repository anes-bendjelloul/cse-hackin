import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { env, farmerTokens } from "../config/env.js";

export const db = new DatabaseSync(
  env.AQUAQUOTA_DB_PATH ??
    fileURLToPath(new URL("../../aquaquota.sqlite", import.meta.url)),
);
db.exec(`
  PRAGMA busy_timeout=5000;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
    token_hash TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS pools (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS members (
    pool_id TEXT REFERENCES pools(id), user_id TEXT REFERENCES users(id),
    PRIMARY KEY(pool_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS plots (
    id TEXT PRIMARY KEY, pool_id TEXT NOT NULL REFERENCES pools(id),
    farmer_id TEXT NOT NULL REFERENCES users(id), crop TEXT NOT NULL,
    area REAL NOT NULL, efficiency REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS crop_plantings (
    plot_id TEXT PRIMARY KEY REFERENCES plots(id), crop_id TEXT NOT NULL,
    planting_date TEXT NOT NULL, assessment_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS planting_history (
    id TEXT PRIMARY KEY, plot_id TEXT NOT NULL REFERENCES plots(id), crop_id TEXT NOT NULL,
    planting_date TEXT NOT NULL, assessment_id TEXT UNIQUE, status TEXT NOT NULL,
    created_at TEXT NOT NULL, activated_at TEXT, ended_at TEXT, schedule TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_active_planting ON planting_history(plot_id) WHERE status='active';
  CREATE TABLE IF NOT EXISTS plot_locations (
    plot_id TEXT PRIMARY KEY REFERENCES plots(id), latitude REAL NOT NULL, longitude REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS weather_series (
    id TEXT PRIMARY KEY,plot_id TEXT NOT NULL REFERENCES plots(id),created_at TEXT NOT NULL,
    location TEXT NOT NULL,data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS seasonal_scenarios (
    id TEXT PRIMARY KEY,plot_id TEXT NOT NULL REFERENCES plots(id),created_at TEXT NOT NULL,
    plot_snapshot TEXT NOT NULL,result TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS daily_inputs (
    plot_id TEXT REFERENCES plots(id), day TEXT NOT NULL, kc REAL NOT NULL,
    et REAL NOT NULL, rain REAL NOT NULL, source TEXT NOT NULL, assumptions TEXT NOT NULL,
    PRIMARY KEY(plot_id,day)
  );
  CREATE TABLE IF NOT EXISTS policies (
    pool_id TEXT REFERENCES pools(id), day TEXT NOT NULL, water REAL NOT NULL,
    alpha REAL NOT NULL, priorities TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(pool_id,day)
  );
  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY, pool TEXT NOT NULL, day TEXT NOT NULL,
    inputs TEXT NOT NULL, plan TEXT NOT NULL,
    published TEXT, emergency_approved INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS drafts_scope ON drafts(pool,day);
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
    pool_id TEXT, entity_id TEXT NOT NULL, at TEXT NOT NULL, details TEXT NOT NULL
  );
`);
export function transaction<T>(action: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = action();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
transaction(() => {
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(drafts)")
      .all()
      .map((row) => row.name),
  );
  for (const [name, type] of [
    ["snapshot", "TEXT"],
    ["created_by", "TEXT"],
    ["published_by", "TEXT"],
    ["created_at", "TEXT"],
  ]) {
    if (!columns.has(name))
      db.exec(`ALTER TABLE drafts ADD COLUMN ${name} ${type}`);
  }
});
export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function audit(
  actor: string,
  action: string,
  pool: string | null,
  entity: string,
  details: unknown = {},
) {
  db.prepare(
    "INSERT INTO audit(actor,action,pool_id,entity_id,at,details) VALUES (?,?,?,?,?,?)",
  ).run(
    actor,
    action,
    pool,
    entity,
    new Date().toISOString(),
    JSON.stringify(details),
  );
}

// Insert once. Restarting never resets user edits or revoked credentials.
transaction(() => {
  if (env.MANAGER_API_TOKEN)
    db.prepare(
      "INSERT OR IGNORE INTO users(id,name,role,token_hash) VALUES (?,?,?,?)",
    ).run(
      "manager",
      "Initial manager",
      "manager",
      tokenHash(env.MANAGER_API_TOKEN),
    );
  if (
    env.AQUAQUOTA_SEED_DEMO !== "true" ||
    db.prepare("SELECT name FROM migrations WHERE name='demo-seed-v1'").get()
  )
    return;
  db.prepare(
    "INSERT OR IGNORE INTO pools(id,name,source) VALUES ('demo','Demonstration pool','synthetic')",
  ).run();
  if (db.prepare("SELECT id FROM users WHERE id='manager'").get())
    db.prepare("INSERT OR IGNORE INTO members VALUES ('demo','manager')").run();
  for (const [index, crop] of ["tomato", "potato", "wheat"].entries()) {
    const farmerId = "F0" + (index + 1),
      plotId = "P0" + (index + 1);
    const token = farmerTokens[farmerId as keyof typeof farmerTokens];
    db.prepare(
      "INSERT OR IGNORE INTO users(id,name,role,token_hash) VALUES (?,?,?,?)",
    ).run(
      farmerId,
      "Demo farmer " + (index + 1),
      "farmer",
      token ? tokenHash(token) : null,
    );
    db.prepare("INSERT OR IGNORE INTO members VALUES ('demo',?)").run(farmerId);
    db.prepare(
      "INSERT OR IGNORE INTO plots(id,pool_id,farmer_id,crop,area,efficiency) VALUES (?,'demo',?,?,?,0.8)",
    ).run(plotId, farmerId, crop, [0.8, 0.7, 0.5][index]);
    db.prepare(
      "INSERT OR IGNORE INTO daily_inputs VALUES (?,'2026-12-11',1,4,0,'synthetic','Report demonstration inputs')",
    ).run(plotId);
  }
  db.prepare(
    "INSERT OR IGNORE INTO policies(pool_id,day,water,alpha,priorities) VALUES ('demo','2026-12-11',75,0.6,?)",
  ).run(JSON.stringify({ P01: 3, P02: 2, P03: 1 }));
  db.prepare("INSERT INTO migrations VALUES ('demo-seed-v1')").run();
});
