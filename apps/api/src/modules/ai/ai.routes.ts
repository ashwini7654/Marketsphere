import { Router } from "express";
import { z } from "zod";
import { config } from "../../config/env";
import { store } from "../../data/store";
import { paginate, paginationQuerySchema } from "../../lib/pagination";
import { requireRole } from "../../middleware/auth";
import { runStructuredGeneration } from "./ai.orchestrator";
import { PROMPT_TEMPLATES } from "./ai.prompts";

export const aiRouter = Router();

const generateRequestSchema = z.object({
  templateId: z.string().trim().min(1),
  input: z.record(z.string(), z.unknown()),
  maxTokens: z.coerce.number().int().min(32).max(2048).optional(),
});

aiRouter.get("/templates", (req, res) => {
  const templates = Object.values(PROMPT_TEMPLATES).map((tpl) => ({
    id: tpl.id,
    version: tpl.version,
    description: tpl.description,
  }));

  res.status(200).json({
    enabled: config.aiAssistantEnabled,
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
