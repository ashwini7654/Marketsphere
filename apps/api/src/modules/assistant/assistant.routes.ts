import { randomUUID } from "node:crypto";
import { Router } from "express";
import { config } from "../../config/env";
import { store } from "../../data/store";
import type { AssistantCitation } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";
import { recordRetrievalSignal } from "../../observability/metrics";
import {
  detectPromptInjection,
  redactSensitiveData,
  sanitizeOutputString,
} from "../../security/aiSecurity";
import {
  assistantFeedbackSchema,
  assistantStreamSchema,
} from "./assistant.schemas";

export const assistantRouter = Router();

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function buildGroundedAnswer(
  message: string,
  context: "customer" | "seller" | "admin",
): { text: string; citations: AssistantCitation[] } {
  const q = message.toLowerCase();
  const citations: AssistantCitation[] = [];

  // Order lookup grounding
  const orderIdMatch = message.match(/\bORD-\d{3,6}\b/i);
  if (orderIdMatch) {
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === orderIdMatch[0].toLowerCase(),
    );
    if (order) {
      citations.push({
        type: "order",
        id: order.id,
        title: `Order ${order.id}`,
        href: `/orders/${order.id}`,
        detail: `${order.status} · ${formatDollars(order.totalCents)}`,
      });
      const latestEvent = order.timeline[order.timeline.length - 1];
      return {
        text: `Order ${order.id} is currently ${order.status}. Latest update: ${latestEvent.label} (${latestEvent.location}). Total is ${formatDollars(order.totalCents)} across ${order.items.length} line item(s).`,
        citations,
      };
    }
  }

  if (q.includes("order") || q.includes("track") || q.includes("shipping")) {
    const recent = store.orders.slice(0, 3);
    for (const order of recent) {
      citations.push({
        type: "order",
        id: order.id,
        title: `Order ${order.id}`,
        href: `/orders/${order.id}`,
        detail: `${order.status} · ${order.customerName}`,
      });
    }
    return {
      text: `There are ${store.orders.length} orders in the current workspace. Recent orders include ${recent
        .map((o) => `${o.id} (${o.status})`)
        .join(", ")}. Enter an order ID like ORD-1042 for exact tracking details.`,
      citations,
    };
  }

  if (context === "seller" && (q.includes("stock") || q.includes("low") || q.includes("inventory"))) {
    const lowProducts = store.products.filter((p) =>
      p.skus.some((s) => s.stock <= s.lowStockThreshold),
    );
    for (const product of lowProducts.slice(0, 4)) {
      const lowest = [...product.skus].sort((a, b) => a.stock - b.stock)[0];
      citations.push({
        type: "product",
        id: product.id,
        title: product.name,
        href: `/products/${product.id}`,
        detail: `${lowest.code}: ${lowest.stock} left`,
      });
    }
    return {
      text: lowProducts.length
        ? `${lowProducts.length} listing(s) have SKUs at or below their low-stock threshold. Priority restocks: ${lowProducts
            .slice(0, 3)
            .map((p) => p.name)
            .join(", ")}.`
        : "All active SKUs are currently above their low-stock thresholds.",
      citations,
    };
  }

  // Catalog matching grounding
  const terms = q
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !["the", "and", "for", "with", "under", "show", "find", "what", "have"].includes(t));

  const maxPriceMatch = q.match(/under\s*\$?(\d+)/i);
  const maxCents = maxPriceMatch ? Number(maxPriceMatch[1]) * 100 : undefined;

  const matched = store.products
    .filter((product) => {
      if (product.status !== "active") return false;
      const minPrice = Math.min(...product.skus.map((s) => s.priceCents));
      if (maxCents !== undefined && minPrice > maxCents) return false;
      if (terms.length === 0) return true;
      const haystack = `${product.name} ${product.category} ${product.description} ${product.vendorName}`.toLowerCase();
      return terms.some((term) => haystack.includes(term));
    })
    .slice(0, 3);

  for (const product of matched) {
    const minPrice = Math.min(...product.skus.map((s) => s.priceCents));
    citations.push({
      type: "product",
      id: product.id,
      title: product.name,
      href: `/products/${product.id}`,
      detail: `From ${formatDollars(minPrice)} · ${product.vendorName}`,
    });
  }

  if (matched.length === 0) {
    return {
      text: "I couldn't find active catalog or order records matching that request. Try filtering directly on the storefront, asking about a category (electronics, home, apparel, office), or referencing an order ID such as ORD-1042.",
      citations: [],
    };
  }

  const summaryList = matched
    .map((p) => {
      const minPrice = Math.min(...p.skus.map((s) => s.priceCents));
      return `${p.name} (from ${formatDollars(minPrice)})`;
    })
    .join(", ");

  return {
    text: `Based on the current catalog, here are the closest matches: ${summaryList}. Open any citation below to inspect SKU availability and vendor details.`,
    citations,
  };
}

assistantRouter.get("/status", (req, res) => {
  res.status(200).json({
    enabled: config.aiEnabled && config.aiAssistantEnabled,
    mode: "grounded_catalog_retrieval",
    requestId: req.requestId,
  });
});

assistantRouter.post("/stream", async (req, res, next) => {
  try {
    if (!config.aiEnabled || !config.aiAssistantEnabled) {
      throw new HttpError(
        503,
        "AI_UNAVAILABLE",
        "The assistant is currently unavailable. Core shopping and seller workflows remain fully usable.",
      );
    }

    const input = assistantStreamSchema.parse(req.body);
    const safety = detectPromptInjection(input.message);
    if (!safety.safe) {
      throw new HttpError(
        400,
        "AI_PROMPT_BLOCKED",
        "Request blocked due to disallowed instructions or active content.",
      );
    }
    const { redacted } = redactSensitiveData(input.message);
    const { text, citations } = buildGroundedAnswer(redacted, input.context);
    recordRetrievalSignal(citations.length > 0);
    const safeText = sanitizeOutputString(text);
    const messageId = `msg-${randomUUID().slice(0, 8)}`;

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");

    const words = safeText.split(" ");
    const chunkSize = 4;
    let aborted = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        aborted = true;
      }
    });

    res.write(JSON.stringify({ type: "meta", messageId }) + "\n");

    for (let i = 0; i < words.length; i += chunkSize) {
      if (aborted) return;
      const chunk = words.slice(i, i + chunkSize).join(" ") + (i + chunkSize < words.length ? " " : "");
      res.write(JSON.stringify({ type: "delta", content: chunk }) + "\n");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    if (aborted) return;
    res.write(JSON.stringify({ type: "citations", citations }) + "\n");
    res.write(JSON.stringify({ type: "done", messageId }) + "\n");
    res.end();
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    next(err);
  }
});

assistantRouter.post("/feedback", (req, res, next) => {
  try {
    const input = assistantFeedbackSchema.parse(req.body);
    const record = {
      id: `fb-${randomUUID().slice(0, 8)}`,
      messageId: input.messageId,
      rating: input.rating,
      correction: input.correction,
      createdAt: new Date().toISOString(),
    };
    store.assistantFeedback.push(record);
    res.status(201).json({
      item: record,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
