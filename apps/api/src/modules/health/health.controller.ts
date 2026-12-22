import type { Request, Response } from "express";
import { getHealthStatus, getReadinessStatus } from "./health.service";

export function handleHealth(req: Request, res: Response): void {
  res.status(200).json({
    ...getHealthStatus(),
    requestId: req.requestId,
  });
}

export function handleReadiness(req: Request, res: Response): void {
  res.status(200).json({
    ...getReadinessStatus(),
    requestId: req.requestId,
  });
}
