import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./errorHandler";

export type ActorRole = "anonymous" | "customer" | "seller" | "admin";

export interface ActorContext {
  role: ActorRole;
  userId?: string;
  vendorId?: string;
}

declare global {
  namespace Express {
    interface Request {
      actor: ActorContext;
    }
  }
}

const VALID_ROLES = new Set<ActorRole>(["customer", "seller", "admin"]);

/**
 * Header-based actor context adapter for Assessment 02.
 * In production, replace with verified JWT / session middleware.
 */
export function actorContextMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const rawRole = req.header("x-actor-role")?.trim().toLowerCase() as
    | ActorRole
    | undefined;
  const role: ActorRole =
    rawRole && VALID_ROLES.has(rawRole) ? rawRole : "anonymous";
  const userId = req.header("x-user-id")?.trim() || undefined;
  const vendorId = req.header("x-vendor-id")?.trim() || undefined;

  req.actor = { role, userId, vendorId };
  next();
}

export function requireRole(...allowed: Exclude<ActorRole, "anonymous">[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.actor.role === "anonymous") {
      next(
        new HttpError(
          401,
          "UNAUTHORIZED",
          "Authentication required for this endpoint.",
        ),
      );
      return;
    }
    if (!allowed.includes(req.actor.role)) {
      next(
        new HttpError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        ),
      );
      return;
    }
    next();
  };
}

export function assertVendorAccess(req: Request, targetVendorId: string): void {
  if (req.actor.role === "admin") return;
  if (req.actor.role === "seller") {
    if (!req.actor.vendorId || req.actor.vendorId !== targetVendorId) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Sellers can only access or modify resources for their own vendor.",
      );
    }
    return;
  }
  throw new HttpError(
    403,
    "FORBIDDEN",
    "You do not have permission to access this vendor resource.",
  );
}
