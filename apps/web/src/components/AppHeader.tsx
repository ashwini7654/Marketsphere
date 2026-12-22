"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type FormEvent, useRef, useEffect } from "react";
import {
  ShoppingCart,
  Sparkles,
  X,
  Send,
  Square,
  ThumbsUp,
  ThumbsDown,
  Trash2,
  ExternalLink,
  AlertCircle,
  LogIn,
  LogOut,
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useCart } from "@/providers/CartProvider";
import { env } from "@/lib/env";
import {
  ApiClientError,
  streamAssistantReply,
  submitAssistantFeedback,
} from "@/lib/api";
import type { AssistantMessage } from "@/lib/types";

const NAV_LINKS = [
  { href: "/", label: "Store" },
  { href: "/orders", label: "Orders" },
  { href: "/returns", label: "Returns" },
  { href: "/promotions", label: "Promos" },
  { href: "/seller", label: "Seller" },
  { href: "/seller/inventory", label: "Inventory" },
  { href: "/seller/settlements", label: "Settlements" },
  { href: "/admin", label: "Admin" },
] as const;

function getAssistantContext(pathname: string): "customer" | "seller" | "admin" {
  if (pathname.startsWith("/seller")) return "seller";
  if (pathname.startsWith("/admin")) return "admin";
  return "customer";
}

function getSuggestedPrompts(context: "customer" | "seller" | "admin"): string[] {
  if (context === "seller") {
    return [
      "Which SKUs are low on stock?",
      "Show recent orders to fulfill",
      "Find electronics listings",
    ];
  }
  if (context === "admin") {
    return [
      "Summarize recent orders",
      "Check status of ORD-1042",
      "Show active office products",
    ];
  }
  return [
    "Find home items under $130",
    "Track order ORD-1042",
    "Show wireless headphones",
  ];
}

export function AppHeader() {
  const pathname = usePathname() ?? "/";
  const { itemCount } = useCart();
  const { user, logout } = useAuth();
  const [assistantOpen, setAssistantOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <Link
              href="/"
              className="shrink-0 text-sm font-semibold tracking-tight text-zinc-900"
            >
              MarketSphere
            </Link>
            <nav
              aria-label="Primary"
              className="hidden items-center gap-1 md:flex"
            >
              {NAV_LINKS.map((link) => {
                const isActive =
                  link.href === "/"
                    ? pathname === "/" || pathname.startsWith("/products")
                    : link.href === "/seller"
                      ? pathname === "/seller"
                      : pathname.startsWith(link.href);

                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-zinc-100 text-zinc-900"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {env.aiAssistantEnabled ? (
              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                <span>Assistant</span>
              </button>
            ) : null}

            {user ? (
              <div className="hidden items-center gap-1.5 sm:flex">
                <span className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium capitalize text-zinc-700">
                  {user.role.replace("_", " ")}
                </span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Out</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </Link>
            )}

            <Link
              href="/cart"
              aria-label={`Cart with ${itemCount} items`}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
            >
              <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cart</span>
              {itemCount > 0 ? (
                <span className="ml-0.5 rounded-full bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium leading-none text-white">
                  {itemCount}
                </span>
              ) : null}
            </Link>
          </div>
        </div>

        {/* Mobile nav strip */}
        <nav
          aria-label="Mobile navigation"
          className="flex gap-1 overflow-x-auto border-t border-zinc-100 px-4 py-1.5 md:hidden"
        >
          {NAV_LINKS.map((link) => {
            const isActive =
              link.href === "/"
                ? pathname === "/" || pathname.startsWith("/products")
                : link.href === "/seller"
                  ? pathname === "/seller"
                  : pathname.startsWith(link.href);

            return (
              <Link
                key={link.href}
                href={link.href}
                className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${
                  isActive
                    ? "bg-zinc-100 text-zinc-900"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {env.aiAssistantEnabled && assistantOpen ? (
        <AssistantPanel
          context={getAssistantContext(pathname)}
          onClose={() => setAssistantOpen(false)}
        />
      ) : null}
    </>
  );
}

const HISTORY_STORAGE_KEY = "marketsphere.assistant.history.v1";

export function AssistantPanel({
  context,
  onClose,
}: {
  context: "customer" | "seller" | "admin";
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<AssistantMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.sessionStorage.getItem(HISTORY_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as AssistantMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [correctionFor, setCorrectionFor] = useState<string | null>(null);
  const [correctionText, setCorrectionText] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const persistable = messages.filter((m) => !m.isStreaming);
      window.sessionStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(persistable.slice(-20)),
      );
    } catch {
      // Ignore sessionStorage errors.
    }
  }, [messages]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  async function sendMessage(rawPrompt: string) {
    const prompt = rawPrompt.trim();
    if (!prompt || isStreaming) return;

    const userMsg: AssistantMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: prompt,
    };
    const pendingId = `asst-${Date.now()}`;
    const placeholder: AssistantMessage = {
      id: pendingId,
      role: "assistant",
      content: "",
      isStreaming: true,
    };

    const historySnapshot = messages
      .filter((m) => !m.isError && m.content.trim().length > 0)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, placeholder]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamAssistantReply(
        {
          message: prompt,
          context,
          history: historySnapshot,
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === "meta" && event.messageId) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === pendingId ? { ...m, id: event.messageId! } : m,
                ),
              );
            } else if (event.type === "delta" && event.content) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.isStreaming
                    ? { ...m, content: m.content + event.content }
                    : m,
                ),
              );
            } else if (event.type === "citations" && event.citations) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.isStreaming ? { ...m, citations: event.citations } : m,
                ),
              );
            } else if (event.type === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.isStreaming ? { ...m, isStreaming: false } : m,
                ),
              );
            }
          },
        },
      );
      setMessages((prev) =>
        prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.isStreaming
              ? {
                  ...m,
                  isStreaming: false,
                  content: m.content
                    ? `${m.content} (stopped)`
                    : "Response stopped.",
                }
              : m,
          ),
        );
      } else {
        const safeMessage =
          err instanceof ApiClientError
            ? err.message
            : "The assistant is currently unavailable. Core marketplace workflows remain usable.";
        setMessages((prev) =>
          prev.map((m) =>
            m.isStreaming
              ? {
                  ...m,
                  isStreaming: false,
                  isError: true,
                  content: safeMessage,
                }
              : m,
          ),
        );
      }
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleStop() {
    abortControllerRef.current?.abort();
  }

  function handleClear() {
    abortControllerRef.current?.abort();
    setMessages([]);
    setCorrectionFor(null);
    setCorrectionText("");
  }

  async function handleFeedback(
    messageId: string,
    rating: "helpful" | "not_helpful",
    correction?: string,
  ) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              feedback: rating,
              correctionSubmitted: Boolean(correction?.trim()),
            }
          : m,
      ),
    );
    if (rating === "not_helpful" && !correction) {
      setCorrectionFor(messageId);
    } else {
      setCorrectionFor(null);
      setCorrectionText("");
    }
    try {
      await submitAssistantFeedback({ messageId, rating, correction });
    } catch {
      // Keep UI responsive; feedback submission is best-effort.
    }
  }

  const prompts = getSuggestedPrompts(context);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-zinc-900/20"
      role="dialog"
      aria-modal="true"
      aria-label="MarketSphere Assistant"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-zinc-700" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Assistant
              </h2>
              <p className="text-xs capitalize text-zinc-500">
                {context} workspace
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {messages.length > 0 ? (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear conversation"
                className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close assistant"
              className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">
                Ask about products, prices, inventory thresholds, or order
                tracking. Answers cite matching catalog and order records when
                available.
              </p>
              <div className="space-y-2">
                {prompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="block w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-zinc-900 text-white"
                      : msg.isError
                        ? "border border-amber-200 bg-amber-50 text-amber-900"
                        : "border border-zinc-200 bg-zinc-50 text-zinc-800"
                  }`}
                >
                  {msg.isError ? (
                    <div className="flex items-start gap-2">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                        aria-hidden="true"
                      />
                      <span>{msg.content}</span>
                    </div>
                  ) : (
                    <span>
                      {msg.content}
                      {msg.isStreaming && !msg.content ? "Thinking..." : null}
                      {msg.isStreaming ? (
                        <span
                          aria-hidden="true"
                          className="ml-1 inline-block h-3.5 w-1 animate-pulse bg-zinc-500 align-middle"
                        />
                      ) : null}
                    </span>
                  )}
                </div>

                {msg.citations && msg.citations.length > 0 ? (
                  <div className="mt-2 w-full max-w-[90%] space-y-1.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
                      Sources
                    </p>
                    {msg.citations.map((citation) => (
                      <Link
                        key={`${citation.type}-${citation.id}`}
                        href={citation.href}
                        onClick={onClose}
                        className="flex items-center justify-between rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs transition-colors hover:bg-zinc-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-900">
                            {citation.title}
                          </p>
                          <p className="truncate text-zinc-500">
                            {citation.detail}
                          </p>
                        </div>
                        <ExternalLink
                          className="ml-2 h-3.5 w-3.5 shrink-0 text-zinc-400"
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                ) : null}

                {msg.role === "assistant" && !msg.isStreaming && !msg.isError ? (
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-500">
                    <button
                      type="button"
                      aria-label="Mark helpful"
                      onClick={() => void handleFeedback(msg.id, "helpful")}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-zinc-100 ${
                        msg.feedback === "helpful"
                          ? "font-medium text-emerald-700"
                          : ""
                      }`}
                    >
                      <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                      <span>Helpful</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Suggest correction"
                      onClick={() => void handleFeedback(msg.id, "not_helpful")}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-zinc-100 ${
                        msg.feedback === "not_helpful"
                          ? "font-medium text-amber-700"
                          : ""
                      }`}
                    >
                      <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                      <span>Needs fix</span>
                    </button>
                    {msg.correctionSubmitted ? (
                      <span className="text-[11px] text-zinc-400">
                        Feedback saved
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {correctionFor === msg.id ? (
                  <form
                    className="mt-2 flex w-full max-w-[90%] gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleFeedback(msg.id, "not_helpful", correctionText);
                    }}
                  >
                    <input
                      type="text"
                      value={correctionText}
                      onChange={(e) => setCorrectionText(e.target.value)}
                      placeholder="Optional correction..."
                      className="flex-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs focus:border-zinc-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800"
                    >
                      Send
                    </button>
                  </form>
                ) : null}
              </div>
            ))
          )}
          <div ref={scrollEndRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="border-t border-zinc-200 bg-white p-3"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about products or orders..."
              aria-label="Assistant prompt"
              disabled={isStreaming}
              className="flex-1 rounded-md border border-zinc-200 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none disabled:bg-zinc-50"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                aria-label="Stop response"
                className="inline-flex h-9 items-center gap-1 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="inline-flex h-9 items-center gap-1 rounded-md bg-zinc-900 px-3 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-zinc-400">
            Optional assistant grounded in current catalog and order data.
          </p>
        </form>
      </div>
    </div>
  );
}
