import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./errorHandler";

interface Bucket {
  count: number;
  resetAt: number;
}

const allLimiters: Array<Map<string, Bucket>> = [];

export function resetAllRateLimiters(): void {
  for (const store of allLimiters) {
    store.clear();
  }
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
}) {
  const buckets = new Map<string, Bucket>();
  allLimiters.push(buckets);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const rawKey = options.keyFn
      ? options.keyFn(req)
      : req.ip || req.socket.remoteAddress || "unknown";
    const key = `${options.name}:${rawKey}`;

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.max - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);

    res.setHeader("RateLimit-Limit", String(options.max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (bucket.count > options.max) {
      res.setHeader("Retry-After", String(resetSeconds));
      next(
        new HttpError(
          429,
          "RATE_LIMITED",
          "Too many requests. Please wait a moment and try again.",
        ),
      );
      return;
    }

    next();
  };
}
