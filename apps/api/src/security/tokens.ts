import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { config } from "../config/env";
import { signJwt, verifyJwt, type JwtClaims, type UserRole } from "./jwt";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  vendorId?: string;
  passwordHash: string;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  try {
    const derived = scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Local demo accounts (passwords read from env or deterministic local dev placeholders).
const demoPass = process.env.DEMO_USER_PASSWORD || "MarketSphere!Dev2026";

export const demoUsers: AuthUser[] = [
  {
    id: "usr-riya",
    email: "riya.patel@example.com",
    name: "Riya Patel",
    role: "customer",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-daniel",
    email: "daniel.kim@example.com",
    name: "Daniel Kim",
    role: "customer",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-northstar",
    email: "seller@northstar.example",
    name: "Northstar Seller",
    role: "seller",
    vendorId: "vnd-northstar",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-atelier",
    email: "seller@atelier.example",
    name: "Atelier Seller",
    role: "seller",
    vendorId: "vnd-atelier",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-warehouse",
    email: "warehouse@marketsphere.example",
    name: "Warehouse Operator",
    role: "warehouse_operator",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-support",
    email: "support@marketsphere.example",
    name: "Support Agent",
    role: "support_agent",
    passwordHash: hashPassword(demoPass),
  },
  {
    id: "usr-admin",
    email: "admin@marketsphere.example",
    name: "Platform Admin",
    role: "admin",
    passwordHash: hashPassword(demoPass),
  },
];

interface RefreshTokenRecord {
  jti: string;
  familyId: string;
  userId: string;
  revoked: boolean;
  replacedByJti?: string;
  expiresAt: number;
}

class TokenRevocationStore {
  private readonly revokedAccessJtis = new Set<string>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();

  reset(): void {
    this.revokedAccessJtis.clear();
    this.refreshTokens.clear();
  }

  issueTokenPair(user: AuthUser, existingFamilyId?: string) {
    const familyId = existingFamilyId ?? randomUUID();

    const access = signJwt(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        vendorId: user.vendorId,
        typ: "access",
      },
      config.jwtSecret,
      config.accessTokenTtlSeconds,
    );

    const refresh = signJwt(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        vendorId: user.vendorId,
        typ: "refresh",
        fam: familyId,
      },
      config.jwtSecret,
      config.refreshTokenTtlSeconds,
    );

    this.refreshTokens.set(refresh.claims.jti, {
      jti: refresh.claims.jti,
      familyId,
      userId: user.id,
      revoked: false,
      expiresAt: refresh.claims.exp,
    });

    return {
      accessToken: access.token,
      accessExpiresIn: config.accessTokenTtlSeconds,
      refreshToken: refresh.token,
      refreshExpiresIn: config.refreshTokenTtlSeconds,
      accessClaims: access.claims,
      refreshClaims: refresh.claims,
    };
  }

  isAccessTokenRevoked(jti: string): boolean {
    return this.revokedAccessJtis.has(jti);
  }

  revokeAccessToken(jti: string): void {
    this.revokedAccessJtis.add(jti);
  }

  revokeFamily(familyId: string): void {
    for (const record of this.refreshTokens.values()) {
      if (record.familyId === familyId) {
        record.revoked = true;
      }
    }
  }

  rotateRefreshToken(token: string): {
    user: AuthUser;
    pair: ReturnType<TokenRevocationStore["issueTokenPair"]>;
  } | null {
    const claims: JwtClaims | null = verifyJwt(
      token,
      config.jwtSecret,
      "refresh",
    );
    if (!claims || !claims.fam) return null;

    const record = this.refreshTokens.get(claims.jti);
    if (!record) return null;

    // Replay / reuse detection: revoke entire token family immediately!
    if (record.revoked) {
      this.revokeFamily(record.familyId);
      return null;
    }

    const user = demoUsers.find((u) => u.id === record.userId);
    if (!user) {
      this.revokeFamily(record.familyId);
      return null;
    }

    record.revoked = true;
    const nextPair = this.issueTokenPair(user, record.familyId);
    record.replacedByJti = nextPair.refreshClaims.jti;
    return { user, pair: nextPair };
  }

  revokeRefreshToken(token: string): void {
    const claims = verifyJwt(token, config.jwtSecret, "refresh");
    if (!claims) return;
    const record = this.refreshTokens.get(claims.jti);
    if (record) {
      this.revokeFamily(record.familyId);
    }
  }
}

export const tokenStore = new TokenRevocationStore();
