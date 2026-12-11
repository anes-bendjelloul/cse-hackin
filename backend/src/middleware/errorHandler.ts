import type { ErrorRequestHandler } from "express";
import { AppError } from "../utils/appError.js";

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  _next,
) => {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      error: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }

  console.error("Unhandled API error:", error);
  res.status(500).json({ error: "Internal server error" });
};
