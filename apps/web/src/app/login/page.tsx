"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { LogIn, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export default function LoginPage() {
  const router = useRouter();
  const { user, login, register, logout } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === "register") {
      const parsed = registerSchema.safeParse({ name, email, password });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Please check your details.");
        return;
      }
      setSubmitting(true);
      try {
        await register(parsed.data.name, parsed.data.email, parsed.data.password);
        router.push("/");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to create account right now.",
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check your credentials.");
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data.email, parsed.data.password);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to sign in right now.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(next: "login" | "register") {
    setMode(next);
    setError(null);
  }

  if (user) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-zinc-900">
          <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h1 className="text-lg font-semibold">Signed in</h1>
        </div>
        <p className="mt-2 text-sm text-zinc-600">
          Active session for{" "}
          <span className="font-medium text-zinc-900">{user.email}</span>
        </p>
        <div className="mt-4 space-y-1 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
          <p>
            Role:{" "}
            <span className="font-medium capitalize text-zinc-900">
              {user.role.replace("_", " ")}
            </span>
          </p>
          {user.vendorId ? (
            <p>
              Vendor ID:{" "}
              <span className="font-mono text-zinc-900">{user.vendorId}</span>
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          {mode === "login"
            ? "Sign in to MarketSphere"
            : "Create a MarketSphere account"}
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          {mode === "login"
            ? "Authenticate with your account to access role-protected workflows."
            : "Sign up as a customer account to track orders and returns."}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        {mode === "register" ? (
          <div>
            <label
              htmlFor="register-name"
              className="block text-xs font-medium text-zinc-700"
            >
              Full name
            </label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex Rivera"
              className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none"
            />
          </div>
        ) : null}

        <div>
          <label
            htmlFor="login-email"
            className="block text-xs font-medium text-zinc-700"
          >
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-xs font-medium text-zinc-700"
          >
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={
              mode === "login" ? "Enter password" : "At least 8 characters"
            }
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none"
          />
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
        >
          {mode === "login" ? (
            <>
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? "Signing in..." : "Sign in"}</span>
            </>
          ) : (
            <>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? "Creating account..." : "Create account"}</span>
            </>
          )}
        </button>

        <div className="border-t border-zinc-100 pt-3 text-center text-xs text-zinc-600">
          {mode === "login" ? (
            <>
              Don&apos;t have an account?{" "}
              <button
                type="button"
                onClick={() => switchMode("register")}
                className="font-medium text-zinc-900 underline underline-offset-2 hover:text-zinc-700"
              >
                Create account
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="font-medium text-zinc-900 underline underline-offset-2 hover:text-zinc-700"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </form>

      {mode === "login" ? (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
          <p className="font-medium text-zinc-800">Local demo accounts</p>
          <p className="mt-1 font-mono text-[11px] text-zinc-600">
            admin@marketsphere.example · seller@northstar.example · riya.patel@example.com
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Uses <span className="font-mono">DEMO_USER_PASSWORD</span> from API env.
          </p>
        </div>
      ) : null}
    </div>
  );
}
