import type { RequestHandler } from "express";
import { getFarms } from "../services/farmService.js";

export const listFarms: RequestHandler = (_req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.json({ data: getFarms(res.locals.user), source: "stored" });
};
