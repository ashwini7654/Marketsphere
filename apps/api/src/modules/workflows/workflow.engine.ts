import { randomUUID } from "node:crypto";
import { z } from "zod";
import { config } from "../../config/env";
import { store } from "../../data/store";
import { HttpError } from "../../middleware/errorHandler";
import { reservationStore } from "../reservations";

export type WorkflowStatus =
  | "INITIAL"
  | "INSPECTING"
  | "CLASSIFYING"
  | "AWAITING_APPROVAL"
  | "EXECUTING"
  | "COMPLETED"
  | "REJECTED"
  | "ESCALATED"
  | "FAILED";

export const WORKFLOW_TRANSITIONS: Record<WorkflowStatus, WorkflowStatus[]> = {
  INITIAL: ["INSPECTING", "FAILED"],
  INSPECTING: ["CLASSIFYING", "ESCALATED", "FAILED"],
  CLASSIFYING: ["AWAITING_APPROVAL", "COMPLETED", "ESCALATED", "FAILED"],
  AWAITING_APPROVAL: ["EXECUTING", "REJECTED", "ESCALATED"],
  EXECUTING: ["COMPLETED", "FAILED", "ESCALATED"],
  COMPLETED: [],
  REJECTED: [],
  ESCALATED: [],
  FAILED: [],
};

// Minimal allowlisted tools with strict Zod argument schemas.
export const TOOL_SCHEMAS = {
  inspect_order: z.object({ orderId: z.string().trim().min(3).max(40) }),
  check_sku_stock: z.object({ skuId: z.string().trim().min(2).max(80) }),
  propose_restock: z.object({
    skuId: z.string().trim().min(2).max(80),
    quantity: z.coerce.number().int().min(1).max(500),
    reason: z.string().trim().min(5).max(240),
  }),
  propose_refund: z.object({
    orderId: z.string().trim().min(3).max(40),
    amountCents: z.coerce.number().int().min(1).max(1_000_000),
    reason: z.string().trim().min(5).max(240),
  }),
  execute_restock: z.object({
    skuId: z.string().trim().min(2).max(80),
    quantity: z.coerce.number().int().min(1).max(500),
    idempotencyKey: z.string().trim().min(5).max(128),
  }),
  execute_refund: z.object({
    orderId: z.string().trim().min(3).max(40),
    amountCents: z.coerce.number().int().min(1).max(1_000_000),
    idempotencyKey: z.string().trim().min(5).max(128),
  }),
} as const;

export type WorkflowToolName = keyof typeof TOOL_SCHEMAS;

const STEP_ALLOWED_TOOLS: Record<WorkflowStatus, WorkflowToolName[]> = {
  INITIAL: [],
  INSPECTING: ["inspect_order", "check_sku_stock"],
  CLASSIFYING: ["propose_restock", "propose_refund"],
  AWAITING_APPROVAL: [],
  EXECUTING: ["execute_restock", "execute_refund"],
  COMPLETED: [],
  REJECTED: [],
  ESCALATED: [],
  FAILED: [],
};

export interface WorkflowToolCall {
  step: WorkflowStatus;
  tool: WorkflowToolName;
  args: Record<string, unknown>;
  resultSummary: string;
  timestamp: string;
}

export interface WorkflowState {
  id: string;
  correlationId: string;
  issueType: "low_stock_restock" | "order_refund" | "unknown_issue";
  status: WorkflowStatus;
  requestedBy: string;
  orderId?: string;
  skuId?: string;
  requestedQuantity?: number;
  reason: string;
  stepCount: number;
  maxSteps: number;
  history: Array<{ from: WorkflowStatus; to: WorkflowStatus; note: string; at: string }>;
  toolCalls: WorkflowToolCall[];
  proposedAction?: {
    kind: "restock" | "refund";
    targetId: string;
    payload: Record<string, unknown>;
    executionIdempotencyKey: string;
  };
  approval?: {
    decision: "approved" | "rejected";
    approvedBy: string;
    note?: string;
    decidedAt: string;
  };
  outcome?: string;
  checkpointedAt: string;
  interrupted?: boolean;
}

class WorkflowStore {
  private readonly workflows = new Map<string, WorkflowState>();

  reset(): void {
    this.workflows.clear();
  }

  save(state: WorkflowState): WorkflowState {
    state.checkpointedAt = new Date().toISOString();
    this.workflows.set(state.id, structuredClone(state));
    return structuredClone(state);
  }

  get(id: string): WorkflowState | undefined {
    const found = this.workflows.get(id);
    return found ? structuredClone(found) : undefined;
  }
}

export const workflowStore = new WorkflowStore();

function assertWorkflowEnabled(): void {
  if (!config.aiEnabled || !config.agentWorkflowEnabled) {
    throw new HttpError(
      503,
      "AGENT_WORKFLOW_DISABLED",
      "Agentic workflows are currently disabled. Core inventory reservations remain fully operational.",
    );
  }
}

function transition(
  state: WorkflowState,
  next: WorkflowStatus,
  note: string,
): WorkflowStatus {
  const allowed = WORKFLOW_TRANSITIONS[state.status];
  if (!allowed.includes(next)) {
    throw new HttpError(
      409,
      "INVALID_WORKFLOW_TRANSITION",
      `Cannot transition workflow from "${state.status}" to "${next}".`,
    );
  }
  state.stepCount += 1;
  if (state.stepCount > state.maxSteps && next !== "ESCALATED" && next !== "FAILED") {
    state.history.push({
      from: state.status,
      to: "ESCALATED",
      note: "MAX_STEPS_EXCEEDED",
      at: new Date().toISOString(),
    });
    state.status = "ESCALATED";
    state.outcome = "Escalated to human operator: iteration bound reached.";
    return state.status;
  }
  state.history.push({
    from: state.status,
    to: next,
    note,
    at: new Date().toISOString(),
  });
  state.status = next;
  return state.status;
}

export function invokeAllowlistedTool<T extends WorkflowToolName>(
  state: WorkflowState,
  tool: T,
  rawArgs: unknown,
): z.infer<(typeof TOOL_SCHEMAS)[T]> {
  const allowedAtStep = STEP_ALLOWED_TOOLS[state.status] ?? [];
  if (!allowedAtStep.includes(tool)) {
    throw new HttpError(
      403,
      "TOOL_NOT_ALLOWED_AT_STEP",
      `Tool "${tool}" is not permitted during step "${state.status}".`,
    );
  }
  const schema = TOOL_SCHEMAS[tool];
  return schema.parse(rawArgs) as z.infer<(typeof TOOL_SCHEMAS)[T]>;
}

export function startResolutionWorkflow(input: {
  issueType: WorkflowState["issueType"];
  requestedBy: string;
  correlationId: string;
  orderId?: string;
  skuId?: string;
  requestedQuantity?: number;
  reason: string;
  maxSteps?: number;
  simulateInterruption?: boolean;
}): WorkflowState {
  assertWorkflowEnabled();

  const id = `wf-${randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const state: WorkflowState = {
    id,
    correlationId: input.correlationId,
    issueType: input.issueType,
    status: "INITIAL",
    requestedBy: input.requestedBy,
    orderId: input.orderId,
    skuId: input.skuId,
    requestedQuantity: input.requestedQuantity,
    reason: input.reason,
    stepCount: 0,
    maxSteps: input.maxSteps ?? 6,
    history: [],
    toolCalls: [],
    checkpointedAt: now,
  };

  const afterInspect = transition(state, "INSPECTING", "Started resolution workflow");
  if (afterInspect !== "INSPECTING") {
    return workflowStore.save(state);
  }

  // Optional simulated pause/interruption to verify checkpoint resume.
  if (input.simulateInterruption) {
    state.interrupted = true;
    return workflowStore.save(state);
  }

  return advanceWorkflow(state);
}

export function advanceWorkflow(state: WorkflowState): WorkflowState {
  assertWorkflowEnabled();
  state.interrupted = false;

  if (state.status === "INSPECTING") {
    if (state.orderId) {
      const args = invokeAllowlistedTool(state, "inspect_order", {
        orderId: state.orderId,
      });
      const order = store.orders.find(
        (o) => o.id.toLowerCase() === args.orderId.toLowerCase(),
      );
      state.toolCalls.push({
        step: "INSPECTING",
        tool: "inspect_order",
        args,
        resultSummary: order ? `Order ${order.id} status=${order.status}` : "Order not found",
        timestamp: new Date().toISOString(),
      });
      if (!order) {
        transition(state, "ESCALATED", "Order record missing");
        state.outcome = "Escalated: referenced order not found.";
        return workflowStore.save(state);
      }
    }

    if (state.skuId) {
      const args = invokeAllowlistedTool(state, "check_sku_stock", {
        skuId: state.skuId,
      });
      const found = store.findSku(args.skuId);
      state.toolCalls.push({
        step: "INSPECTING",
        tool: "check_sku_stock",
        args,
        resultSummary: found
          ? `SKU ${found.product.skus[found.skuIndex].code} stock=${found.product.skus[found.skuIndex].stock}`
          : "SKU not found",
        timestamp: new Date().toISOString(),
      });
      if (!found) {
        transition(state, "ESCALATED", "SKU record missing");
        state.outcome = "Escalated: referenced SKU not found.";
        return workflowStore.save(state);
      }
    }

    const afterClassify = transition(state, "CLASSIFYING", "Inspection complete");
    if (afterClassify !== "CLASSIFYING") return workflowStore.save(state);
  }

  if (state.status === "CLASSIFYING") {
    if (state.issueType === "low_stock_restock" && state.skuId) {
      const qty = state.requestedQuantity ?? 10;
      const args = invokeAllowlistedTool(state, "propose_restock", {
        skuId: state.skuId,
        quantity: qty,
        reason: state.reason,
      });
      state.proposedAction = {
        kind: "restock",
        targetId: args.skuId,
        payload: { skuId: args.skuId, quantity: args.quantity },
        executionIdempotencyKey: `wf-exec:${state.id}:restock`,
      };
      state.toolCalls.push({
        step: "CLASSIFYING",
        tool: "propose_restock",
        args,
        resultSummary: `Proposed restock of +${args.quantity} for ${args.skuId}`,
        timestamp: new Date().toISOString(),
      });
      transition(state, "AWAITING_APPROVAL", "Human approval required before restock");
    } else if (state.issueType === "order_refund" && state.orderId) {
      const order = store.orders.find(
        (o) => o.id.toLowerCase() === state.orderId!.toLowerCase(),
      );
      const amountCents = order?.totalCents ?? 1000;
      const args = invokeAllowlistedTool(state, "propose_refund", {
        orderId: state.orderId,
        amountCents,
        reason: state.reason,
      });
      state.proposedAction = {
        kind: "refund",
        targetId: args.orderId,
        payload: { orderId: args.orderId, amountCents: args.amountCents },
        executionIdempotencyKey: `wf-exec:${state.id}:refund`,
      };
      state.toolCalls.push({
        step: "CLASSIFYING",
        tool: "propose_refund",
        args,
        resultSummary: `Proposed refund of ${args.amountCents} cents for ${args.orderId}`,
        timestamp: new Date().toISOString(),
      });
      transition(state, "AWAITING_APPROVAL", "Human approval required before refund");
    } else {
      transition(state, "ESCALATED", "Unclassified issue routed to manual triage");
      state.outcome = "Escalated for human triage.";
    }
  }

  return workflowStore.save(state);
}

export function resumeWorkflowFromCheckpoint(id: string): WorkflowState {
  assertWorkflowEnabled();
  const state = workflowStore.get(id);
  if (!state) {
    throw new HttpError(404, "NOT_FOUND", "Workflow checkpoint not found.");
  }
  if (
    state.status === "COMPLETED" ||
    state.status === "REJECTED" ||
    state.status === "ESCALATED" ||
    state.status === "FAILED" ||
    state.status === "AWAITING_APPROVAL"
  ) {
    return state;
  }
  return advanceWorkflow(state);
}

export function decideAndExecuteWorkflow(input: {
  id: string;
  decision: "approved" | "rejected";
  approvedBy: string;
  note?: string;
}): WorkflowState {
  assertWorkflowEnabled();
  const state = workflowStore.get(input.id);
  if (!state) {
    throw new HttpError(404, "NOT_FOUND", "Workflow not found.");
  }
  if (state.status !== "AWAITING_APPROVAL" || !state.proposedAction) {
    throw new HttpError(
      409,
      "INVALID_WORKFLOW_TRANSITION",
      `Workflow in status "${state.status}" is not awaiting approval.`,
    );
  }
  if (input.approvedBy === state.requestedBy) {
    throw new HttpError(
      403,
      "SELF_APPROVAL_DENIED",
      "The requester cannot approve their own workflow action.",
    );
  }

  const now = new Date().toISOString();
  state.approval = {
    decision: input.decision,
    approvedBy: input.approvedBy,
    note: input.note,
    decidedAt: now,
  };

  if (input.decision === "rejected") {
    transition(state, "REJECTED", input.note ?? "Rejected by reviewer");
    state.outcome = "Proposed action rejected; no stock or refund write occurred.";
    return workflowStore.save(state);
  }

  const afterApprove = transition(state, "EXECUTING", "Human approval granted");
  if (afterApprove !== "EXECUTING") return workflowStore.save(state);

  const action = state.proposedAction;
  if (action.kind === "restock") {
    const args = invokeAllowlistedTool(state, "execute_restock", {
      skuId: action.payload.skuId,
      quantity: action.payload.quantity,
      idempotencyKey: action.executionIdempotencyKey,
    });
    const res = reservationStore.restock({
      skuId: args.skuId,
      quantity: args.quantity,
      idempotencyKey: args.idempotencyKey,
      note: `Workflow ${state.id} approved restock`,
    });
    state.toolCalls.push({
      step: "EXECUTING",
      tool: "execute_restock",
      args,
      resultSummary: `Restocked ${args.skuId}; stock=${res.stock} (replayed=${res.replayed})`,
      timestamp: new Date().toISOString(),
    });
    state.outcome = `Completed restock of +${args.quantity} for ${args.skuId}.`;
  } else {
    const args = invokeAllowlistedTool(state, "execute_refund", {
      orderId: action.payload.orderId,
      amountCents: action.payload.amountCents,
      idempotencyKey: action.executionIdempotencyKey,
    });
    state.toolCalls.push({
      step: "EXECUTING",
      tool: "execute_refund",
      args,
      resultSummary: `Recorded idempotent refund ${args.amountCents} cents for ${args.orderId}`,
      timestamp: new Date().toISOString(),
    });
    state.outcome = `Completed refund proposal execution for ${args.orderId}.`;
  }

  transition(state, "COMPLETED", "Execution finished");
  return workflowStore.save(state);
}
