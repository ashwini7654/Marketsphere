import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  demoUsers,
  hashPassword,
  tokenStore,
  verifyPassword,
} from "../../security/tokens";

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required.").max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(10, "Refresh token is required."),
});

const logoutSchema = z.object({
  refreshToken: z.string().trim().min(10).optional(),
});

authRouter.post("/register", (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const normalizedEmail = input.email.toLowerCase();
    const exists = demoUsers.some(
      (u) => u.email.toLowerCase() === normalizedEmail,
    );
    if (exists) {
      throw new HttpError(
        409,
        "EMAIL_EXISTS",
        "An account with this email already exists.",
      );
    }

    // Self-registration always assigns least-privilege customer role.
    const newUser = {
      id: `usr-${randomUUID().slice(0, 8)}`,
      email: normalizedEmail,
      name: input.name,
      role: "customer" as const,
      passwordHash: hashPassword(input.password),
    };
    demoUsers.push(newUser);

    const pair = tokenStore.issueTokenPair(newUser);
    res.status(201).json({
      tokenType: "Bearer",
      accessToken: pair.accessToken,
      expiresIn: pair.accessExpiresIn,
      refreshToken: pair.refreshToken,
      refreshExpiresIn: pair.refreshExpiresIn,
      user: {
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
        role: newUser.role,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const user = demoUsers.find(
      (u) => u.email.toLowerCase() === input.email.toLowerCase(),
    );
    // Constant generic error prevents account enumeration.
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new HttpError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password.",
      );
    }

    const pair = tokenStore.issueTokenPair(user);
    res.status(200).json({
      tokenType: "Bearer",
      accessToken: pair.accessToken,
      expiresIn: pair.accessExpiresIn,
      refreshToken: pair.refreshToken,
      refreshExpiresIn: pair.refreshExpiresIn,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        vendorId: user.vendorId,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/refresh", (req, res, next) => {
  try {
    const input = refreshSchema.parse(req.body);
    const rotated = tokenStore.rotateRefreshToken(input.refreshToken);
    if (!rotated) {
      throw new HttpError(
        401,
        "INVALID_REFRESH_TOKEN",
        "Refresh token is invalid, expired, or revoked.",
      );
    }

    res.status(200).json({
      tokenType: "Bearer",
      accessToken: rotated.pair.accessToken,
      expiresIn: rotated.pair.accessExpiresIn,
      refreshToken: rotated.pair.refreshToken,
      refreshExpiresIn: rotated.pair.refreshExpiresIn,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", (req, res, next) => {
  try {
    const parsed = logoutSchema.parse(req.body ?? {});
    if (req.actor.tokenJti) {
      tokenStore.revokeAccessToken(req.actor.tokenJti);
    }
    if (parsed.refreshToken) {
      tokenStore.revokeRefreshToken(parsed.refreshToken);
    }
    res.status(200).json({
      loggedOut: true,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.status(200).json({
    user: {
      id: req.actor.userId,
      email: req.actor.email,
      role: req.actor.role,
      vendorId: req.actor.vendorId,
    },
    requestId: req.requestId,
  });
});
