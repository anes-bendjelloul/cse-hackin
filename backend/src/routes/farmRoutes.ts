import { Router } from "express";
import { listFarms } from "../controllers/farmController.js";

export const farmRoutes = Router().get("/", listFarms);
