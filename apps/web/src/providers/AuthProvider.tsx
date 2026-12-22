"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { env } from "@/lib/env";

export type UserRole =
  | "customer"
  | "seller"
  | "warehouse_operator"
  | "support_agent"
  | "admin";

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  role: UserRole;
  vendorId?: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

interface AuthContextValue {
  session: AuthSession | null;
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

export const AUTH_STORAGE_KEY = "marketsphere.auth.v1";

const AuthContext = createContext<AuthContextValue | null>(null);

export function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    return typeof parsed.accessToken === "string" ? parsed.accessToken : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as AuthSession;
        if (parsed?.accessToken && parsed?.user?.role) {
          setSession(parsed);
        }
      }
    } catch {
      // Ignore invalid sessionStorage data.
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await fetch(`${env.apiUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      let message = "Invalid email or password.";
      try {
        const payload = (await res.json()) as { error?: { message?: string } };
        if (payload.error?.message) {
          message = payload.error.message;
        }
      } catch {
        // Keep safe generic error.
      }
      throw new Error(message);
    }

    const data = (await res.json()) as {
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    };

    const nextSession: AuthSession = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
    };

    setSession(nextSession);
    try {
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextSession));
    } catch {
      // Ignore storage failures.
    }
    return data.user;
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await fetch(`${env.apiUrl}/api/v1/auth/register`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, email, password }),
      });

      if (!res.ok) {
        let message = "Unable to create account.";
        try {
          const payload = (await res.json()) as {
            error?: { message?: string };
          };
          if (payload.error?.message) {
            message = payload.error.message;
          }
        } catch {
          // Keep safe generic error.
        }
        throw new Error(message);
      }

      const data = (await res.json()) as {
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
      };

      const nextSession: AuthSession = {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user,
      };

      setSession(nextSession);
      try {
        window.sessionStorage.setItem(
          AUTH_STORAGE_KEY,
          JSON.stringify(nextSession),
        );
      } catch {
        // Ignore storage failures.
      }
      return data.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const current = session;
    setSession(null);
    try {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
    if (!current) return;
    try {
      await fetch(`${env.apiUrl}/api/v1/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${current.accessToken}`,
        },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
    } catch {
      // Best-effort server revocation.
    }
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      accessToken: session?.accessToken ?? null,
      isAuthenticated: Boolean(session),
      login,
      register,
      logout,
    }),
    [session, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
