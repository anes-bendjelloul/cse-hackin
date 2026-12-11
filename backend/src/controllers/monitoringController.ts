import type { RequestHandler } from "express";
import { getMockNDVI } from "../services/monitoringService.js";

export const getNDVI: RequestHandler = (_req, res) => {
  res.json({ data: getMockNDVI(), source: "mock" });
};
