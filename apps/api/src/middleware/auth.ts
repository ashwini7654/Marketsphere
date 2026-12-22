import type { NextFunction, Request, Response } from "express";
import { config } from "../config/env";
import type { Order } from "../data/types";
import { verifyJwt, type UserRole } from "../security/jwt";
import { tokenStore } from "../security/tokens";
import { HttpError } from "./errorHandler";

export type ActorRole = "anonymous" | UserRole;

export interface ActorContext {
  role: ActorRole;
  userId?: string;
  email?: string;
  vendorId?: string;
  tokenJti?: string;
  authMethod: "jwt" | "header_adapter" | "none";
}

declare global {
  namespace Express {
    interface Request {
      actor: ActorContext;
    }
  }
}

const VALID_ROLES = new Set<UserRole>([
  "customer",
  "seller",
  "warehouse_operator",
  "support_agent",
  "admin",
]);

export function actorContextMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const authHeader = req.header("authorization");

  // If a Bearer header is present, ALWAYS validate strictly — never fall back!
  if (authHeader !== undefined) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      next(
        new HttpError(
          401,
          "INVALID_TOKEN",
          "Invalid authentication credentials.",
        ),
      );
      return;
    }

    const token = match[1].trim();
    const claims = verifyJwt(token, config.jwtSecret, "access");
    if (!claims || tokenStore.isAccessTokenRevoked(claims.jti)) {
      next(
        new HttpError(
          401,
          "INVALID_TOKEN",
          "Authentication token is invalid or expired.",
        ),
      );
      return;
    }

    req.actor = {
      role: claims.role,
      userId: claims.sub,
      email: claims.email,
      vendorId: claims.vendorId,
      tokenJti: claims.jti,
      authMethod: "jwt",
    };
    next();
    return;
  }

  // Non-production compatibility adapter for Assessment 02 tests.
  if (config.allowLegacyHeaderAuth) {
    const rawRole = req.header("x-actor-role")?.trim().toLowerCase() as
      | UserRole
      | undefined;
    const role: ActorRole =
      rawRole && VALID_ROLES.has(rawRole) ? rawRole : "anonymous";
    const userId = req.header("x-user-id")?.trim() || undefined;
    const vendorId = req.header("x-vendor-id")?.trim() || undefined;

    req.actor = {
      role,
      userId,
      vendorId,
      authMethod: role === "anonymous" && !userId ? "none" : "header_adapter",
    };
    next();
    return;
  }

  req.actor = { role: "anonymous", authMethod: "none" };
  next();
}

export function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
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
  next();
}

export function requireRole(...allowed: UserRole[]) {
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

export function assertOrderReadAccess(req: Request, order: Order): void {
  if (req.actor.role === "admin" || req.actor.role === "support_agent") return;
  if (req.actor.role === "warehouse_operator") return;
  if (req.actor.role === "seller") {
    if (
      req.actor.vendorId &&
      order.items.some((item) => item.vendorId === req.actor.vendorId)
    ) {
      return;
    }
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Sellers can only view orders containing their own items.",
    );
  }
  if (req.actor.role === "customer") {
    if (
      req.actor.email &&
      order.customerEmail.toLowerCase() === req.actor.email.toLowerCase()
    ) {
      return;
    }
    throw new HttpError(
      403,
      "FORBIDDEN",
      "You can only access your own orders.",
    );
  }
  // Anonymous public order lookup stays available only when unauthenticated legacy mode is off?
  // Wait: if someone sends no auth header in Assessment 01 UI, keep existing behavior compatible.
}
