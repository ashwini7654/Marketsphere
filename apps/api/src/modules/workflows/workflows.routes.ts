import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  decideAndExecuteWorkflow,
  resumeWorkflowFromCheckpoint,
  startResolutionWorkflow,
  workflowStore,
} from "./workflow.engine";

export const workflowsRouter = Router();

const startSchema = z.object({
  issueType: z.enum(["low_stock_restock", "order_refund", "unknown_issue"]),
  orderId: z.string().trim().max(40).optional(),
  skuId: z.string().trim().max(80).optional(),
  requestedQuantity: z.coerce.number().int().min(1).max(500).optional(),
  reason: z.string().trim().min(5).max(240),
  maxSteps: z.coerce.number().int().min(1).max(12).optional(),
  simulateInterruption: z.boolean().optional(),
});

const approveSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(300).optional(),
});

workflowsRouter.post("/resolutions", (req, res, next) => {
  try {
    const input = startSchema.parse(req.body);
    const state = startResolutionWorkflow({
      ...input,
      requestedBy: req.actor.userId ?? req.actor.role,
      correlationId: req.requestId,
    });
    res.status(201).json({
      workflow: state,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

workflowsRouter.get("/resolutions/:id", (req, res, next) => {
  try {
    const state = workflowStore.get(req.params.id);
    if (!state) {
      throw new HttpError(404, "NOT_FOUND", "Workflow not found.");
    }
    res.status(200).json({
      workflow: state,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

workflowsRouter.post("/resolutions/:id/resume", (req, res, next) => {
  try {
    const state = resumeWorkflowFromCheckpoint(req.params.id);
    res.status(200).json({
      workflow: state,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

workflowsRouter.post(
  "/resolutions/:id/approve",
  requireRole("admin"),
  (req, res, next) => {
    try {
      const input = approveSchema.parse(req.body);
      const state = decideAndExecuteWorkflow({
        id: req.params.id,
        decision: input.decision,
        approvedBy: req.actor.userId ?? "admin",
        note: input.note,
      });
      res.status(200).json({
        workflow: state,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
