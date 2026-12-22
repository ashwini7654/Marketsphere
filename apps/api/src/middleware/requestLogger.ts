import type { NextFunction, Request, Response } from "express";
import { recordHttpRequest } from "../observability/metrics";

export function requestLoggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    recordHttpRequest(req.method, res.statusCode, durationMs);
    const entry = {
      level: "info",
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
    };
    console.log(JSON.stringify(entry));
  });

  next();
}
