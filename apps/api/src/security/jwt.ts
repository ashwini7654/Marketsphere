import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type UserRole =
  | "customer"
  | "seller"
  | "warehouse_operator"
  | "support_agent"
  | "admin";

export interface JwtClaims {
  sub: string;
  email: string;
  role: UserRole;
  vendorId?: string;
  typ: "access" | "refresh";
  jti: string;
  fam?: string; // refresh token family for replay revocation
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): Buffer {
  const padded = input
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  return Buffer.from(padded, "base64");
}

function signHmac(data: string, secret: string): string {
  return base64UrlEncode(createHmac("sha256", secret).update(data).digest());
}

export function signJwt(
  payload: Omit<JwtClaims, "iat" | "exp" | "jti"> & { jti?: string },
  secret: string,
  ttlSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): { token: string; claims: JwtClaims } {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: JwtClaims = {
    ...payload,
    jti: payload.jti ?? randomUUID(),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const body = base64UrlEncode(JSON.stringify(claims));
  const unsigned = `${header}.${body}`;
  const signature = signHmac(unsigned, secret);
  return { token: `${unsigned}.${signature}`, claims };
}

export function verifyJwt(
  token: string,
  secret: string,
  expectedType: "access" | "refresh",
  nowSeconds = Math.floor(Date.now() / 1000),
): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, bodyB64, sigB64] = parts;
  if (!headerB64 || !bodyB64 || !sigB64) return null;

  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as {
      alg?: string;
      typ?: string;
    };
    // Strictly pin HS256 to prevent alg:none and algorithm confusion attacks.
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;

    const expectedSig = signHmac(`${headerB64}.${bodyB64}`, secret);
    const sigBuf = Buffer.from(sigB64);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

    const claims = JSON.parse(
      base64UrlDecode(bodyB64).toString("utf8"),
    ) as JwtClaims;

    if (
      claims.typ !== expectedType ||
      typeof claims.sub !== "string" ||
      typeof claims.jti !== "string" ||
      typeof claims.exp !== "number" ||
      typeof claims.iat !== "number"
    ) {
      return null;
    }

    if (claims.exp <= nowSeconds) return null;
    return claims;
  } catch {
    return null;
  }
}
