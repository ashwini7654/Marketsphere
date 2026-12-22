import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config/env";
import { store } from "../../data/store";
import { paginate, paginationQuerySchema } from "../../lib/pagination";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  isToolAllowedForRole,
  redactUnknown,
  TEMPLATE_REQUIRED_TOOL,
  type AIToolName,
} from "../../security/aiSecurity";
import { runStructuredGeneration } from "./ai.orchestrator";
import { PROMPT_TEMPLATES } from "./ai.prompts";

export const aiRouter = Router();

export interface AIActionApprovalRecord {
  id: string;
  action: "propose_refund" | "propose_bulk_price_update" | "propose_seller_suspension";
  targetId: string;
  proposedPayload: Record<string, unknown>;
  rationale: string;
  requestedBy: string;
  requestedRole: string;
  correlationId: string;
  status: "pending_approval" | "approved" | "rejected";
  approvedBy?: string;
  decisionNote?: string;
  decidedAt?: string;
  exactActionSnapshot?: Record<string, unknown>;
  createdAt: string;
}

export const aiApprovalRecords: AIActionApprovalRecord[] = [];

export function resetAIApprovalRecords(): void {
  aiApprovalRecords.length = 0;
}

const generateRequestSchema = z.object({
  templateId: z.string().trim().min(1),
  input: z.record(z.string(), z.unknown()),
  maxTokens: z.coerce.number().int().min(32).max(2048).optional(),
});

const proposeActionSchema = z.object({
  action: z.enum([
    "propose_refund",
    "propose_bulk_price_update",
    "propose_seller_suspension",
  ]),
  targetId: z.string().trim().min(1).max(120),
  proposedPayload: z.record(z.string(), z.unknown()),
  rationale: z.string().trim().min(10).max(500),
});

const decideActionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(400).optional(),
});

aiRouter.get("/templates", (req, res) => {
  const templates = Object.values(PROMPT_TEMPLATES).map((tpl) => ({
    id: tpl.id,
    version: tpl.version,
    description: tpl.description,
  }));

  res.status(200).json({
    enabled: config.aiEnabled && config.aiAssistantEnabled,
    provider: config.aiProvider,
    fallbackToMock: config.aiFallbackToMock,
    maxTokens: config.aiMaxTokens,
    templates,
    requestId: req.requestId,
  });
});

aiRouter.get("/requests", requireRole("admin"), (req, res, next) => {
  try {
    const query = paginationQuerySchema.parse(req.query);
    const { items, pagination } = paginate(
      store.aiRequestLogs,
      query.page,
      query.limit,
    );
    res.status(200).json({
      items,
      total: pagination.total,
      pagination,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

aiRouter.post("/generate", async (req, res, next) => {
  try {
    const input = generateRequestSchema.parse(req.body);
    const requiredTool: AIToolName | undefined =
      TEMPLATE_REQUIRED_TOOL[input.templateId];

    // Enforce explicit tool allowlist when an authenticated actor calls /ai/generate.
    if (requiredTool && req.actor.role !== "anonymous") {
      if (!isToolAllowedForRole(req.actor.role, requiredTool)) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          `Role "${req.actor.role}" is not permitted to invoke template "${input.templateId}".`,
        );
      }
    }

    const result = await runStructuredGeneration({
      templateId: input.templateId,
      input: input.input,
      correlationId: req.requestId,
      maxTokens: input.maxTokens,
    });

    res.status(200).json({
      data: result.data,
      meta: result.meta,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

// ── Human-in-the-Loop (HITL) Consequential AI Action Approvals ────────────────
aiRouter.post(
  "/actions/propose",
  requireRole("seller", "support_agent", "admin"),
  (req, res, next) => {
    try {
      const input = proposeActionSchema.parse(req.body);
      if (
        req.actor.role !== "anonymous" &&
        !isToolAllowedForRole(req.actor.role, input.action)
      ) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          `Role "${req.actor.role}" cannot propose "${input.action}".`,
        );
      }

      const record: AIActionApprovalRecord = {
        id: `hitl-${randomUUID().slice(0, 8)}`,
        action: input.action,
        targetId: input.targetId,
        proposedPayload: redactUnknown(input.proposedPayload),
        rationale: redactUnknown(input.rationale),
        requestedBy: req.actor.userId ?? req.actor.role,
        requestedRole: req.actor.role,
        correlationId: req.requestId,
        status: "pending_approval",
        createdAt: new Date().toISOString(),
      };

      aiApprovalRecords.unshift(record);
      res.status(201).json({
        item: record,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

aiRouter.get(
  "/actions",
  requireRole("support_agent", "admin"),
  (req, res, next) => {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const { items, pagination } = paginate(
        aiApprovalRecords,
        query.page,
        query.limit,
      );
      res.status(200).json({
        items,
        total: pagination.total,
        pagination,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

aiRouter.post(
  "/actions/:id/approve",
  requireRole("admin"),
  (req, res, next) => {
    try {
      const record = aiApprovalRecords.find((r) => r.id === req.params.id);
      if (!record) {
        throw new HttpError(404, "NOT_FOUND", "Approval request not found.");
      }
      if (record.status !== "pending_approval") {
        throw new HttpError(
          409,
          "ALREADY_DECIDED",
          `Approval request ${record.id} is already "${record.status}".`,
        );
      }

      const approverId = req.actor.userId ?? "admin";
      // Separation of duties: proposer cannot approve their own consequential AI action.
      if (approverId === record.requestedBy) {
        throw new HttpError(
          403,
          "SELF_APPROVAL_DENIED",
          "The requester cannot approve their own consequential AI action.",
        );
      }

      const input = decideActionSchema.parse(req.body);
      const decidedAt = new Date().toISOString();
      record.status = input.decision;
      record.approvedBy = approverId;
      record.decisionNote = input.note;
      record.decidedAt = decidedAt;
      record.exactActionSnapshot = {
        action: record.action,
        targetId: record.targetId,
        proposedPayload: record.proposedPayload,
        approvedBy: approverId,
        decidedAt,
      };

      res.status(200).json({
        item: record,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
