import { z } from "zod";

export interface PromptTemplateDefinition {
  id: string;
  version: string;
  description: string;
  systemPrompt: string;
  inputSchema: z.ZodTypeAny;
  outputSchema: z.ZodTypeAny;
  renderUserPrompt: (input: Record<string, unknown>) => string;
}

const catalogSummaryInput = z.object({
  productName: z.string().trim().min(2).max(120),
  category: z.enum(["electronics", "home", "apparel", "office"]),
  description: z.string().trim().min(10).max(1200),
  priceCents: z.coerce.number().int().positive(),
});

const catalogSummaryOutput = z.object({
  headline: z.string().min(5).max(120),
  highlights: z.array(z.string().min(3).max(120)).min(2).max(5),
  recommendedAudience: z.string().min(5).max(160),
});

const sellerListingCopyInput = z.object({
  title: z.string().trim().min(3).max(120),
  features: z.array(z.string().trim().min(2).max(100)).min(1).max(8),
  tone: z.enum(["neutral", "technical", "warm"]).default("neutral"),
});

const sellerListingCopyOutput = z.object({
  suggestedTitle: z.string().min(3).max(120),
  shortDescription: z.string().min(15).max(360),
  tags: z.array(z.string().min(2).max(32)).min(2).max(6),
});

const returnTriageInput = z.object({
  reason: z.string().trim().min(5).max(400),
  itemCategory: z.enum(["electronics", "home", "apparel", "office"]),
  daysSinceDelivery: z.coerce.number().int().min(0).max(365),
});

const returnTriageOutput = z.object({
  category: z.enum(["damage", "fit_or_preference", "wrong_item", "other"]),
  recommendedAction: z.enum(["approve", "manual_review", "reject"]),
  rationale: z.string().min(10).max(240),
});

export const PROMPT_TEMPLATES: Record<string, PromptTemplateDefinition> = {
  "catalog-summary": {
    id: "catalog-summary",
    version: "1.0.0",
    description:
      "Summarizes a product listing into concise bullet highlights and buyer guidance.",
    systemPrompt:
      "You are a concise commerce copy analyst. Respond with strict JSON matching the requested schema.",
    inputSchema: catalogSummaryInput,
    outputSchema: catalogSummaryOutput,
    renderUserPrompt: (raw) => {
      const input = raw as z.infer<typeof catalogSummaryInput>;
      return [
        `Product: ${input.productName}`,
        `Category: ${input.category}`,
        `Price: $${(input.priceCents / 100).toFixed(2)}`,
        `Description: ${input.description}`,
        'Return JSON with keys: "headline", "highlights" (2-5 strings), "recommendedAudience".',
      ].join("\n");
    },
  },
  "seller-listing-copy": {
    id: "seller-listing-copy",
    version: "1.0.0",
    description:
      "Drafts SEO-friendly seller listing copy and key tags from raw product notes.",
    systemPrompt:
      "You assist marketplace sellers with accurate, hype-free listing copy. Respond strictly in JSON.",
    inputSchema: sellerListingCopyInput,
    outputSchema: sellerListingCopyOutput,
    renderUserPrompt: (raw) => {
      const input = raw as z.infer<typeof sellerListingCopyInput>;
      return [
        `Title: ${input.title}`,
        `Tone: ${input.tone}`,
        `Features: ${input.features.join("; ")}`,
        'Return JSON with keys: "suggestedTitle", "shortDescription", "tags".',
      ].join("\n");
    },
  },
  "return-triage": {
    id: "return-triage",
    version: "1.0.0",
    description:
      "Classifies a customer return reason and recommends an initial workflow action.",
    systemPrompt:
      "You triage marketplace return requests conservatively. Respond strictly in JSON.",
    inputSchema: returnTriageInput,
    outputSchema: returnTriageOutput,
    renderUserPrompt: (raw) => {
      const input = raw as z.infer<typeof returnTriageInput>;
      return [
        `Category: ${input.itemCategory}`,
        `Days since delivery: ${input.daysSinceDelivery}`,
        `Reason: ${input.reason}`,
        'Return JSON with keys: "category", "recommendedAction", "rationale".',
      ].join("\n");
    },
  },
};
