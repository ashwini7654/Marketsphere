import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env";
import { actorContextMiddleware } from "./middleware/auth";
import { errorHandler, HttpError, notFoundHandler } from "./middleware/errorHandler";
import { createRateLimiter } from "./middleware/rateLimit";
import { requestIdMiddleware } from "./middleware/requestId";
import { requestLoggerMiddleware } from "./middleware/requestLogger";
import { metricsRouter } from "./observability/metrics";
import { ADMIN_MODULE, adminRouter } from "./modules/admin";
import { AI_MODULE, aiRouter } from "./modules/ai";
import { ASSISTANT_MODULE, assistantRouter } from "./modules/assistant";
import { AUTH_MODULE, authRouter } from "./modules/auth";
import { CART_MODULE, cartRouter } from "./modules/cart";
import { CATALOG_MODULE, catalogRouter } from "./modules/catalog";
import { CHECKOUT_MODULE, checkoutRouter } from "./modules/checkout";
import { healthRouter } from "./modules/health/health.routes";
import { INTEGRATIONS_MODULE, integrationsRouter } from "./modules/integrations";
import { INVENTORY_MODULE, inventoryRouter } from "./modules/inventory";
import { MCP_MODULE, mcpRouter } from "./modules/mcp";
import { ORDERS_MODULE, ordersRouter } from "./modules/orders";
import { PROMOTIONS_MODULE, promotionsRouter } from "./modules/promotions";
import { RESERVATIONS_MODULE, reservationsRouter } from "./modules/reservations";
import { RETURNS_MODULE, returnsRouter } from "./modules/returns";
import { REVIEWS_MODULE, reviewsRouter } from "./modules/reviews";
import { SELLERS_MODULE, sellersRouter } from "./modules/sellers";
import { SETTLEMENTS_MODULE, settlementsRouter } from "./modules/settlements";
import { UPLOADS_MODULE, uploadsRouter } from "./modules/uploads";
import {
  sellerProductsRouter,
  VENDORS_MODULE,
  vendorsRouter,
} from "./modules/vendors";
import { WORKFLOWS_MODULE, workflowsRouter } from "./modules/workflows";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser / same-origin requests with no Origin header.
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(
          new HttpError(403, "CORS_DENIED", "Origin is not allowed by CORS policy."),
        );
      },
      credentials: true,
    }),
  );

  app.use(
    express.json({
      limit: "4mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody =
          buf.toString("utf8");
      },
    }),
  );
  app.use(requestIdMiddleware);
  app.use(actorContextMiddleware);
  app.use(requestLoggerMiddleware);

  const authLimiter = createRateLimiter({
    name: "auth",
    windowMs: config.rateLimitWindowMs,
    max: config.authRateLimitMax,
  });
  const checkoutLimiter = createRateLimiter({
    name: "checkout",
    windowMs: config.rateLimitWindowMs,
    max: config.checkoutRateLimitMax,
  });
  const aiLimiter = createRateLimiter({
    name: "ai",
    windowMs: config.rateLimitWindowMs,
    max: config.aiRateLimitMax,
  });
  const uploadLimiter = createRateLimiter({
    name: "uploads",
    windowMs: config.rateLimitWindowMs,
    max: config.uploadRateLimitMax,
  });

  app.use(healthRouter);
  app.use(metricsRouter);

  app.get("/api/v1", (req, res) => {
    res.status(200).json({
      service: config.serviceName,
      version: "0.4.0",
      modules: [
        AUTH_MODULE,
        VENDORS_MODULE,
        SELLERS_MODULE,
        CATALOG_MODULE,
        CART_MODULE,
        CHECKOUT_MODULE,
        INVENTORY_MODULE,
        RESERVATIONS_MODULE,
        ORDERS_MODULE,
        PROMOTIONS_MODULE,
        RETURNS_MODULE,
        REVIEWS_MODULE,
        SETTLEMENTS_MODULE,
        UPLOADS_MODULE,
        ADMIN_MODULE,
        ASSISTANT_MODULE,
        AI_MODULE,
        WORKFLOWS_MODULE,
        INTEGRATIONS_MODULE,
        MCP_MODULE,
      ],
      requestId: req.requestId,
    });
  });

  app.use("/api/v1/auth", authLimiter, authRouter);
  app.use("/api/v1/vendors", vendorsRouter);
  app.use("/api/v1/sellers", sellersRouter);
  app.use("/api/v1/catalog", catalogRouter);
  app.use("/api/v1/cart", cartRouter);
  app.use("/api/v1/checkout", checkoutLimiter, checkoutRouter);
  app.use("/api/v1/seller/products", sellerProductsRouter);
  app.use("/api/v1/seller/inventory", inventoryRouter);
  app.use("/api/v1/reservations", reservationsRouter);
  app.use("/api/v1/orders", ordersRouter);
  app.use("/api/v1/promotions", promotionsRouter);
  app.use("/api/v1/returns", returnsRouter);
  app.use("/api/v1/reviews", reviewsRouter);
  app.use("/api/v1/settlements", settlementsRouter);
  app.use("/api/v1/uploads", uploadLimiter, uploadsRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/assistant", aiLimiter, assistantRouter);
  app.use("/api/v1/ai", aiLimiter, aiRouter);
  app.use("/api/v1/workflows", aiLimiter, workflowsRouter);
  app.use("/api/v1/integrations", integrationsRouter);
  app.use("/api/v1/mcp", aiLimiter, mcpRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
