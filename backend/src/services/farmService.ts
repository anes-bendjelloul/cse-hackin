import type { Farm } from "@dzagri/shared";
import type { Principal } from "../middleware/requireManager.js";
import { db } from "./aquaDatabase.js";
export function getFarms(user: Principal): Farm[] {
  const rows = db
    .prepare(
      `SELECT p.*,l.latitude,l.longitude,c.data,u.name AS owner_name
    FROM plots p JOIN members m ON m.pool_id=p.pool_id AND m.user_id=?
    JOIN users u ON u.id=p.farmer_id LEFT JOIN plot_locations l ON l.plot_id=p.id
    LEFT JOIN plot_conditions c ON c.plot_id=p.id
    WHERE (?='manager' OR p.farmer_id=?) ORDER BY p.id`,
    )
    .all(user.id, user.role, user.id);
  return rows.map((row) => {
    const conditions = row.data ? JSON.parse(String(row.data)) : null;
    return {
      id: String(row.id),
      plotId: String(row.id),
      farmerId: String(row.farmer_id),
      poolId: String(row.pool_id),
      name: String(row.owner_name) + " / " + String(row.id),
      region: conditions?.region ?? null,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      areaHectares: Number(row.area),
      soilType: conditions?.soilType ?? null,
      crop: String(row.crop),
      availableWaterM3: null,
      active: Boolean(row.active),
    };
  });
}
