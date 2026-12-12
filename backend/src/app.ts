import cors from "cors";
import express from "express";
import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { apiRoutes } from "./routes/index.js";

export const app = express();

app.use(cors({ origin: env.CLIENT_URL }));
app.use(
  "/ndvi",
  express.static(fileURLToPath(new URL("../public/ndvi/", import.meta.url))),
);
app.use(express.json());
app.use("/api", apiRoutes);
app.use(errorHandler);
