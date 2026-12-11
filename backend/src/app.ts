import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { apiRoutes } from "./routes/index.js";

export const app = express();

app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json());
app.use("/api", apiRoutes);
app.use(errorHandler);
