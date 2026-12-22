import { randomUUID } from "node:crypto";
import { z } from "zod";
import { store } from "../../data/store";
import { config } from "../../config/env";
import { HttpError } from "../../middleware/errorHandler";
import { recordToolCall } from "../../observability/metrics";
import { redactUnknown } from "../../security/aiSecurity";
import type { UserRole } from "../../security/jwt";
import { integrationStore } from "../integrations";

export interface McpToolDefinition {
  name: string;
  description: string;
  accessMode: "read" | "write";
  allowedRoles: readonly UserRole[];
  timeoutMs: number;
  inputSchema: z.ZodTypeAny;
  outputSchema: z.ZodTypeAny;
}

export interface McpAuditEvent {
  id: string;
  correlationId: string;
  toolName: string;
  accessMode: "read" | "write";
  actorId: string;
  actorRole: string;
  idempotencyKey?: string;
  outcome: "succeeded" | "replayed" | "denied" | "compensated" | "failed";
  summary: string;
  createdAt: string;
}

const UNSAFE_ARG_PATTERNS: Array<{ id: string; regex: RegExp }> = [
  { id: "arbitrary_url", regex: /\b(?:https?|file|ftp):\/\//i },
  {
    id: "sql_statement",
    regex: /\b(select\s+.+\s+from|drop\s+table|delete\s+from|insert\s+into)\b|;--/i,
  },
  { id: "shell_command", regex: /\b(rm\s+-rf|curl\s+|wget\s+)\b|\$\(|`/i },
  { id: "path_traversal", regex: /\.\.[/\\]/ },
];

export function assertSafeToolArgs(rawArgs: unknown): void {
  const serialized = JSON.stringify(rawArgs ?? {});
  for (const pattern of UNSAFE_ARG_PATTERNS) {
    if (pattern.regex.test(serialized)) {
      throw new HttpError(
        400,
        "UNSAFE_TOOL_ARGUMENT",
        `Tool argument blocked by safety policy (${pattern.id}).`,
      );
    }
  }
}

export const MCP_TOOLS: Record<string, McpToolDefinition> = {
  get_order_status: {
    name: "get_order_status",
    description: "Read-only lookup of order status and latest fulfillment milestone.",
    accessMode: "read",
    allowedRoles: ["customer", "seller", "support_agent", "admin"],
    timeoutMs: 1500,
    inputSchema: z.object({
      orderId: z.string().trim().min(3).max(40),
    }),
    outputSchema: z.object({
      orderId: z.string(),
      status: z.string(),
      totalCents: z.number().int().min(0),
      latestLocation: z.string(),
    }),
  },
  get_shipment_tracking: {
    name: "get_shipment_tracking",
    description: "Read-only shipment tracking lookup by carrier tracking number.",
    accessMode: "read",
    allowedRoles: [
      "customer",
      "seller",
      "warehouse_operator",
      "support_agent",
      "admin",
    ],
    timeoutMs: 1500,
    inputSchema: z.object({
      trackingNumber: z.string().trim().min(3).max(80),
    }),
    outputSchema: z.object({
      trackingNumber: z.string(),
      status: z.string(),
      orderId: z.string(),
      eventCount: z.number().int().min(0),
    }),
  },
  create_return_request: {
    name: "create_return_request",
    description: "Write tool that opens a return request for a delivered order.",
    accessMode: "write",
    allowedRoles: ["customer", "support_agent", "admin"],
    timeoutMs: 2500,
    inputSchema: z.object({
      orderId: z.string().trim().min(3).max(40),
      skuId: z.string().trim().min(2).max(80),
      quantity: z.coerce.number().int().min(1).max(20),
      reason: z.string().trim().min(5).max(240),
      simulatePostWriteFailure: z.boolean().optional(),
    }),
    outputSchema: z.object({
      returnId: z.string(),
      orderId: z.string(),
      status: z.string(),
      refundAmountCents: z.number().int().min(0),
    }),
  },
  trigger_refund_draft: {
    name: "trigger_refund_draft",
    description: "Write tool that drafts a refund intent for human approval (never auto-captures).",
    accessMode: "write",
    allowedRoles: ["support_agent", "admin"],
    timeoutMs: 2500,
    inputSchema: z.object({
      orderId: z.string().trim().min(3).max(40),
      amountCents: z.coerce.number().int().min(1).max(1_000_000),
      reason: z.string().trim().min(5).max(240),
    }),
    outputSchema: z.object({
      draftId: z.string(),
      orderId: z.string(),
      amountCents: z.number().int().positive(),
      status: z.literal("draft_pending_approval"),
    }),
  },
};

export interface McpStoreState {
  auditLogs: McpAuditEvent[];
  idempotentResults: Map<string, Record<string, unknown>>;
  refundDrafts: Array<{
    draftId: string;
    orderId: string;
    amountCents: number;
    reason: string;
    status: "draft_pending_approval";
  }>;
}

export const mcpStore: McpStoreState = {
  auditLogs: [],
  idempotentResults: new Map(),
  refundDrafts: [],
};

export function resetMcpStore(): void {
  mcpStore.auditLogs = [];
  mcpStore.idempotentResults.clear();
  mcpStore.refundDrafts = [];
}

export function executeMcpTool(input: {
  toolName: string;
  args: unknown;
  explicitApproval: boolean;
  idempotencyKey?: string;
  actor: { role: string; userId?: string; email?: string };
  correlationId: string;
}): { output: Record<string, unknown>; replayed: boolean; accessMode: "read" | "write" } {
  if (!config.aiEnabled) {
    throw new HttpError(
      503,
      "AI_DISABLED",
      "AI and MCP tool execution are currently disabled.",
    );
  }
  const tool = MCP_TOOLS[input.toolName];
  if (!tool) {
    throw new HttpError(404, "TOOL_NOT_FOUND", `MCP tool "${input.toolName}" is not registered.`);
  }

  const actorId = input.actor.userId ?? input.actor.role;
  const log = (
    outcome: McpAuditEvent["outcome"],
    summary: string,
  ): void => {
    const metricOutcome =
      outcome === "succeeded" ? "success" : outcome === "replayed" ? "replayed" : "denied";
    recordToolCall({ tool: tool.name, accessMode: tool.accessMode, outcome: metricOutcome });
    mcpStore.auditLogs.unshift({
      id: `mcpa-${randomUUID().slice(0, 8)}`,
      correlationId: input.correlationId,
      toolName: tool.name,
      accessMode: tool.accessMode,
      actorId,
      actorRole: input.actor.role,
      idempotencyKey: input.idempotencyKey,
      outcome,
      summary: String(redactUnknown(summary)),
      createdAt: new Date().toISOString(),
    });
  };

  if (!tool.allowedRoles.includes(input.actor.role as UserRole)) {
    log("denied", `Role ${input.actor.role} denied for ${tool.name}`);
    throw new HttpError(
      403,
      "FORBIDDEN",
      `Role "${input.actor.role}" is not permitted to invoke tool "${tool.name}".`,
    );
  }

  // Block arbitrary URLs, SQL, shell commands, and path traversal up front.
  assertSafeToolArgs(input.args);

  // Enforce explicit approval and idempotency on write/action tools.
  if (tool.accessMode === "write") {
    if (!input.explicitApproval) {
      log("denied", "Write tool invoked without explicitApproval");
      throw new HttpError(
        400,
        "APPROVAL_REQUIRED",
        `Write tool "${tool.name}" requires explicitApproval: true.`,
      );
    }
    if (!input.idempotencyKey || input.idempotencyKey.trim().length < 3) {
      log("denied", "Write tool invoked without idempotencyKey");
      throw new HttpError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        `Write tool "${tool.name}" requires an idempotencyKey.`,
      );
    }
    const cacheKey = `${tool.name}:${input.idempotencyKey}`;
    const cached = mcpStore.idempotentResults.get(cacheKey);
    if (cached) {
      log("replayed", `Idempotent replay for ${tool.name}`);
      return { output: cached, replayed: true, accessMode: tool.accessMode };
    }
  }

  const parsedArgs = tool.inputSchema.parse(input.args) as Record<string, unknown>;
  let rawOutput: Record<string, unknown>;

  if (tool.name === "get_order_status") {
    const orderId = String(parsedArgs.orderId);
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === orderId.toLowerCase(),
    );
    if (!order) {
      throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (
      input.actor.role === "customer" &&
      (!input.actor.email ||
        order.customerEmail.toLowerCase() !== input.actor.email.toLowerCase())
    ) {
      log("denied", `Customer privacy blocked order ${order.id}`);
      throw new HttpError(403, "FORBIDDEN", "You can only view your own orders.");
    }
    const latest = order.timeline[order.timeline.length - 1];
    rawOutput = {
      orderId: order.id,
      status: order.status,
      totalCents: order.totalCents,
      latestLocation: latest?.location ?? "Online",
    };
  } else if (tool.name === "get_shipment_tracking") {
    const trackingNumber = String(parsedArgs.trackingNumber);
    const shipment = integrationStore.shipments.get(trackingNumber);
    if (!shipment) {
      throw new HttpError(404, "NOT_FOUND", "Shipment not found.");
    }
    rawOutput = {
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
      orderId: shipment.orderId,
      eventCount: shipment.events.length,
    };
  } else if (tool.name === "create_return_request") {
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === String(parsedArgs.orderId).toLowerCase(),
    );
    if (!order) {
      throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status !== "delivered") {
      throw new HttpError(
        409,
        "RETURN_NOT_ELIGIBLE",
        "Returns can only be requested for delivered orders.",
      );
    }
    const line = order.items.find((i) => i.skuId === String(parsedArgs.skuId));
    if (!line) {
      throw new HttpError(400, "INVALID_RETURN_ITEM", "SKU not found on order.");
    }

    const returnId = store.nextReturnId();
    const now = new Date().toISOString();
    const qty = Number(parsedArgs.quantity);
    const record = {
      id: returnId,
      orderId: order.id,
      customerEmail: order.customerEmail,
      status: "requested" as const,
      items: [
        { skuId: line.skuId, quantity: qty, reason: String(parsedArgs.reason) },
      ],
      refundAmountCents: line.unitPriceCents * qty,
      restockOnRefund: true,
      requestedAt: now,
      updatedAt: now,
    };
    store.returns.unshift(record);

    // Compensating rollback if a post-write step fails.
    if (parsedArgs.simulatePostWriteFailure) {
      const idx = store.returns.findIndex((r) => r.id === returnId);
      if (idx !== -1) store.returns.splice(idx, 1);
      log("compensated", `Rolled back return ${returnId} after simulated failure`);
      throw new HttpError(
        500,
        "TOOL_COMPENSATED",
        "Downstream action failed; return creation was safely rolled back.",
      );
    }

    rawOutput = {
      returnId: record.id,
      orderId: record.orderId,
      status: record.status,
      refundAmountCents: record.refundAmountCents,
    };
  } else {
    const draftId = `rfd-${randomUUID().slice(0, 8)}`;
    const draft = {
      draftId,
      orderId: String(parsedArgs.orderId),
      amountCents: Number(parsedArgs.amountCents),
      reason: String(parsedArgs.reason),
      status: "draft_pending_approval" as const,
    };
    mcpStore.refundDrafts.unshift(draft);
    rawOutput = {
      draftId: draft.draftId,
      orderId: draft.orderId,
      amountCents: draft.amountCents,
      status: draft.status,
    };
  }

  // Strictly validate tool output before returning to model/caller.
  const validatedOutput = tool.outputSchema.parse(rawOutput) as Record<
    string,
    unknown
  >;

  if (tool.accessMode === "write" && input.idempotencyKey) {
    mcpStore.idempotentResults.set(
      `${tool.name}:${input.idempotencyKey}`,
      validatedOutput,
    );
  }
  log("succeeded", `Executed ${tool.name}`);
  return { output: validatedOutput, replayed: false, accessMode: tool.accessMode };
}
