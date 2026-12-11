import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { env, farmerTokens } from "../config/env.js";
import { AppError } from "../utils/appError.js";

const digest = (value: string) => createHash("sha256").update(value).digest();

function matchesCredential(header: string | undefined, token: string) {
  const credential = /^Bearer ([^ ]+)$/i.exec(header ?? "");
  return credential && timingSafeEqual(digest(credential[1]), digest(token));
}

export const requireFarmer: RequestHandler = (req, res, next) => {
  const entry = Object.entries(farmerTokens).find(([, token]) =>
    token && matchesCredential(req.get("authorization"), token));
  if (!entry) {
    res.set("WWW-Authenticate", "Bearer");
    return next(new AppError("Farmer credential required", 401));
  }
  res.locals.farmerId = entry[0];
  next();
};

export const requireManager: RequestHandler = (req, res, next) => {
  if (!env.MANAGER_API_TOKEN) {
    return next(new AppError("Manager access is not configured", 503));
  }
  if (!matchesCredential(req.get("authorization"), env.MANAGER_API_TOKEN)) {
    res.set("WWW-Authenticate", "Bearer");
    return next(new AppError("Manager credential required", 401));
  }
  next();
};
