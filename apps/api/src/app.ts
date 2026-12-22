import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env";
import { actorContextMiddleware } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { requestIdMiddleware } from "./middleware/requestId";
import { requestLoggerMiddleware } from "./middleware/requestLogger";
import { ADMIN_MODULE, adminRouter } from "./modules/admin";
import { AI_MODULE, aiRouter } from "./modules/ai";
import { ASSISTANT_MODULE, assistantRouter } from "./modules/assistant";
import { CART_MODULE, cartRouter } from "./modules/cart";
import { CATALOG_MODULE, catalogRouter } from "./modules/catalog";
import { CHECKOUT_MODULE, checkoutRouter } from "./modules/checkout";
import { healthRouter } from "./modules/health/health.routes";
import { INVENTORY_MODULE, inventoryRouter } from "./modules/inventory";
import { ORDERS_MODULE, ordersRouter } from "./modules/orders";
import { PROMOTIONS_MODULE, promotionsRouter } from "./modules/promotions";
import { RETURNS_MODULE, returnsRouter } from "./modules/returns";
import { REVIEWS_MODULE, reviewsRouter } from "./modules/reviews";
import { SELLERS_MODULE, sellersRouter } from "./modules/sellers";
import { SETTLEMENTS_MODULE, settlementsRouter } from "./modules/settlements";
import {
  sellerProductsRouter,
  VENDORS_MODULE,
  vendorsRouter,
} from "./modules/vendors";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(requestIdMiddleware);
  app.use(actorContextMiddleware);
  app.use(requestLoggerMiddleware);

  app.use(healthRouter);

  app.get("/api/v1", (req, res) => {
    res.status(200).json({
      service: config.serviceName,
      version: "0.3.0",
      modules: [
        VENDORS_MODULE,
        SELLERS_MODULE,
        CATALOG_MODULE,
        CART_MODULE,
        CHECKOUT_MODULE,
        INVENTORY_MODULE,
        ORDERS_MODULE,
        PROMOTIONS_MODULE,
        RETURNS_MODULE,
        REVIEWS_MODULE,
        SETTLEMENTS_MODULE,
        ADMIN_MODULE,
        ASSISTANT_MODULE,
        AI_MODULE,
      ],
      requestId: req.requestId,
    });
  });

  app.use("/api/v1/vendors", vendorsRouter);
  app.use("/api/v1/sellers", sellersRouter);
  app.use("/api/v1/catalog", catalogRouter);
  app.use("/api/v1/cart", cartRouter);
  app.use("/api/v1/checkout", checkoutRouter);
  app.use("/api/v1/seller/products", sellerProductsRouter);
  app.use("/api/v1/seller/inventory", inventoryRouter);
  app.use("/api/v1/orders", ordersRouter);
  app.use("/api/v1/promotions", promotionsRouter);
  app.use("/api/v1/returns", returnsRouter);
  app.use("/api/v1/reviews", reviewsRouter);
  app.use("/api/v1/settlements", settlementsRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/assistant", assistantRouter);
  app.use("/api/v1/ai", aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
