import type { RequestHandler } from "express";
import { getFarms } from "../services/farmService.js";

export const listFarms: RequestHandler = (_req, res) => {
  res.json({ data: getFarms(), source: "mock" });
};
