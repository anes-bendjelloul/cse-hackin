import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  MANAGER_API_TOKEN: z.string().min(32).optional(),
  F01_API_TOKEN: z.string().min(32).optional(),
  F02_API_TOKEN: z.string().min(32).optional(),
  F03_API_TOKEN: z.string().min(32).optional(),
  AQUAQUOTA_DB_PATH: z.string().min(1).optional(),
  AQUAQUOTA_SEED_DEMO: z.enum(["true", "false"]).default("true"),
  CDSE_CLIENT_ID: z.string().optional(),
  CDSE_CLIENT_SECRET: z.string().optional(),
  NDVI_LIVE_ENABLED: z.enum(["true", "false"]).default("false"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.string().url().default("http://localhost:3000"),
});

export const env = envSchema.parse(process.env);

export const farmerTokens = { F01: env.F01_API_TOKEN, F02: env.F02_API_TOKEN, F03: env.F03_API_TOKEN };
const credentials = [env.MANAGER_API_TOKEN, ...Object.values(farmerTokens)].filter(Boolean);
if (new Set(credentials).size !== credentials.length) {
  throw new Error("Each manager and farmer must have a distinct API token");
}
