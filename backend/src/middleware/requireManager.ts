import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { AppError } from "../utils/appError.js";

const digest = (value: string) => createHash("sha256").update(value).digest();

export const requireManager: RequestHandler = (req, res, next) => {
  if (!env.MANAGER_API_TOKEN) {
    return next(new AppError("Manager access is not configured", 503));
  }
  const credential = /^Bearer ([^ ]+)$/i.exec(req.get("authorization") ?? "");
  if (!credential || !timingSafeEqual(digest(credential[1]), digest(env.MANAGER_API_TOKEN))) {
    res.set("WWW-Authenticate", "Bearer");
    return next(new AppError("Manager credential required", 401));
  }
  next();
};
