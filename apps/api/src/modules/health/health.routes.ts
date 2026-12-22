import { Router } from "express";
import { handleHealth, handleReadiness } from "./health.controller";

export const healthRouter = Router();

healthRouter.get("/health", handleHealth);
healthRouter.get("/ready", handleReadiness);
