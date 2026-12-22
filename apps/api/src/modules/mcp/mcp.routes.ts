import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../../middleware/auth";
import { executeMcpTool, MCP_TOOLS, mcpStore } from "./mcp.tools";

export const mcpRouter = Router();

const invokeSchema = z.object({
  toolName: z.string().trim().min(1).max(80),
  args: z.record(z.string(), z.unknown()).default({}),
  explicitApproval: z.boolean().default(false),
  idempotencyKey: z.string().trim().max(128).optional(),
});

mcpRouter.get("/tools", (req, res) => {
  const tools = Object.values(MCP_TOOLS).map((tool) => ({
    name: tool.name,
    description: tool.description,
    accessMode: tool.accessMode,
    allowedRoles: tool.allowedRoles,
    timeoutMs: tool.timeoutMs,
  }));
  res.status(200).json({ tools, requestId: req.requestId });
});

mcpRouter.post("/invoke", requireAuth, (req, res, next) => {
  try {
    const input = invokeSchema.parse(req.body);
    const idempotencyKey =
      req.header("idempotency-key")?.trim() || input.idempotencyKey;

    const result = executeMcpTool({
      toolName: input.toolName,
      args: input.args,
      explicitApproval: input.explicitApproval,
      idempotencyKey,
      actor: req.actor,
      correlationId: req.requestId,
    });

    res.status(result.replayed ? 200 : 200).json({
      toolName: input.toolName,
      accessMode: result.accessMode,
      idempotentReplay: result.replayed,
      output: result.output,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

mcpRouter.get("/audit", requireRole("admin"), (req, res) => {
  res.status(200).json({
    items: mcpStore.auditLogs,
    total: mcpStore.auditLogs.length,
    requestId: req.requestId,
  });
});
