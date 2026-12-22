import type { Request, Response } from "express";
import { getHealthStatus, getReadinessStatus } from "./health.service";

export function handleHealth(req: Request, res: Response): void {
  res.status(200).json({
    ...getHealthStatus(),
    requestId: req.requestId,
  });
}

export async function handleReadiness(req: Request, res: Response): Promise<void> {
  const payload = await getReadinessStatus();
  res.status(payload.status === "ready" ? 200 : 503).json({
    ...payload,
    requestId: req.requestId,
  });
}
