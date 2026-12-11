import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  MANAGER_API_TOKEN: z.string().min(32).optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.string().url().default("http://localhost:3000"),
});

export const env = envSchema.parse(process.env);
