import type { RequestHandler } from "express";
import { db, tokenHash } from "../services/aquaDatabase.js";
import { AppError } from "../utils/appError.js";

export interface Principal {
  id: string;
  name: string;
  role: "manager" | "farmer";
}
export const authenticate: RequestHandler = (req, res, next) => {
  const credential = /^Bearer ([^ ]+)$/i.exec(req.get("authorization") ?? "");
  const user =
    credential &&
    db
      .prepare("SELECT id,name,role FROM users WHERE token_hash=? AND active=1")
      .get(tokenHash(credential[1]));
  if (!user) {
    res.set("WWW-Authenticate", "Bearer");
    return next(new AppError("Valid user credential required", 401));
  }
  res.locals.user = user;
  res.locals.farmerId = user.id;
  next();
};
export const requireManager: RequestHandler = (req, res, next) =>
  authenticate(req, res, (error) => {
    if (error) return next(error);
    if (res.locals.user.role !== "manager")
      return next(new AppError("Manager access required", 401));
    next();
  });
export const requireFarmer: RequestHandler = (req, res, next) =>
  authenticate(req, res, (error) => {
    if (error) return next(error);
    if (res.locals.user.role !== "farmer")
      return next(new AppError("Farmer access required", 401));
    next();
  });
export function requirePool(user: Principal, pool: string) {
  if (!db.prepare("SELECT id FROM pools WHERE id=?").get(pool))
    throw new AppError("Unknown resource pool", 404);
  if (
    !db
      .prepare("SELECT user_id FROM members WHERE pool_id=? AND user_id=?")
      .get(pool, user.id)
  )
    throw new AppError("Resource pool access denied", 403);
}
