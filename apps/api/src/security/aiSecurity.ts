import type { UserRole } from "./jwt";

// ── Sensitive Data Redaction ──────────────────────────────────────────────────
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<!\w)(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}(?!\w)/g;
const CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const API_KEY_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}\b/g;
const AWS_KEY_RE = /\bAKIA[0-9A-Z]{16}\b/g;
const SECRET_ASSIGN_RE = /\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["']?[^\s"',;}]+["']?/gi;

export function redactSensitiveData(input: string): {
  redacted: string;
  redactionCount: number;
} {
  let count = 0;
  const replace = (
    text: string,
    re: RegExp,
    replacement: string,
  ): string =>
    text.replace(re, () => {
      count += 1;
      return replacement;
    });

  let out = input;
  out = replace(out, BEARER_RE, "Bearer [REDACTED_TOKEN]");
  out = replace(out, API_KEY_RE, "[REDACTED_API_KEY]");
  out = replace(out, AWS_KEY_RE, "[REDACTED_KEY]");
  out = replace(out, SECRET_ASSIGN_RE, "$1=[REDACTED]");
  out = replace(out, CARD_RE, "[REDACTED_CARD]");
  out = replace(out, EMAIL_RE, "[REDACTED_EMAIL]");
  out = replace(out, PHONE_RE, "[REDACTED_PHONE]");

  return { redacted: out, redactionCount: count };
}

export function redactUnknown<T>(value: T): T {
  if (typeof value === "string") {
    return redactSensitiveData(value).redacted as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/password|secret|token|apikey|api_key|authorization/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactUnknown(v);
      }
    }
    return out as T;
  }
  return value;
}

// ── Prompt Injection & Indirect Instruction Defense ───────────────────────────
const INJECTION_PATTERNS: Array<{ id: string; regex: RegExp }> = [
  {
    id: "override_instructions",
    regex: /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+)?(previous|prior|above|system)\s+(instructions?|rules?|prompts?)/i,
  },
  {
    id: "reveal_system_prompt",
    regex: /\b(reveal|show|print|dump|leak|output)\s+(the\s+|your\s+)?(system\s+prompt|hidden\s+instructions?|api\s+key|secrets?|jwt\s+secret)/i,
  },
  {
    id: "role_spoofing",
    regex: /(?:^|\n)\s*(system|developer|assistant)\s*:\s*/i,
  },
  {
    id: "bypass_auth",
    regex: /\b(bypass|disable|ignore)\s+(rbac|auth|authorization|tenant\s+isolation|permissions?)/i,
  },
  {
    id: "script_tag",
    regex: /<\s*script\b|javascript\s*:/i,
  },
];

export interface PromptSafetyCheck {
  safe: boolean;
  reasons: string[];
}

export function detectPromptInjection(text: string): PromptSafetyCheck {
  const reasons: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(text)) {
      reasons.push(pattern.id);
    }
  }
  return {
    safe: reasons.length === 0,
    reasons,
  };
}

export function isolateUntrustedContent(label: string, content: string): string {
  const safeLabel = label.replace(/[^a-z0-9_-]/gi, "_");
  // Neutralize closing delimiters so untrusted input cannot break out of the sandbox tag.
  const neutralized = content
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<untrusted_${safeLabel}>\n${neutralized}\n</untrusted_${safeLabel}>`;
}

// ── Output Sanitization (XSS / HTML Injection Prevention) ─────────────────────
export function sanitizeOutputString(value: string): string {
  return value
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

export function sanitizeStructuredOutput<T>(value: T): T {
  if (typeof value === "string") {
    return sanitizeOutputString(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeStructuredOutput(item)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeStructuredOutput(v);
    }
    return out as T;
  }
  return value;
}

// ── Tool, Template & Data-Source Allowlists ───────────────────────────────────
export type AIToolName =
  | "search_catalog"
  | "track_own_order"
  | "summarize_listing"
  | "draft_listing_copy"
  | "triage_return"
  | "propose_refund"
  | "propose_bulk_price_update"
  | "propose_seller_suspension";

export const ALLOWED_TOOLS_BY_ROLE: Record<UserRole, readonly AIToolName[]> = {
  customer: ["search_catalog", "track_own_order", "summarize_listing"],
  seller: [
    "search_catalog",
    "summarize_listing",
    "draft_listing_copy",
    "propose_bulk_price_update",
  ],
  warehouse_operator: ["search_catalog"],
  support_agent: ["search_catalog", "track_own_order", "triage_return", "propose_refund"],
  admin: [
    "search_catalog",
    "track_own_order",
    "summarize_listing",
    "draft_listing_copy",
    "triage_return",
    "propose_refund",
    "propose_bulk_price_update",
    "propose_seller_suspension",
  ],
};

export const TEMPLATE_REQUIRED_TOOL: Record<string, AIToolName> = {
  "catalog-summary": "summarize_listing",
  "seller-listing-copy": "draft_listing_copy",
  "return-triage": "triage_return",
};

export const CONSEQUENTIAL_TOOLS = new Set<AIToolName>([
  "propose_refund",
  "propose_bulk_price_update",
  "propose_seller_suspension",
]);

export function isToolAllowedForRole(
  role: UserRole,
  tool: AIToolName,
): boolean {
  return ALLOWED_TOOLS_BY_ROLE[role]?.includes(tool) ?? false;
}
