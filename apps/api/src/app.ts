import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { requestIdMiddleware } from "./middleware/requestId";
import { requestLoggerMiddleware } from "./middleware/requestLogger";
import { ADMIN_MODULE, adminRouter } from "./modules/admin";
import { ASSISTANT_MODULE, assistantRouter } from "./modules/assistant";
import { CATALOG_MODULE, catalogRouter } from "./modules/catalog";
import { healthRouter } from "./modules/health/health.routes";
import { INVENTORY_MODULE, inventoryRouter } from "./modules/inventory";
import { ORDERS_MODULE, ordersRouter } from "./modules/orders";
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
  app.use(requestLoggerMiddleware);

  app.use(healthRouter);

  app.get("/api/v1", (req, res) => {
    res.status(200).json({
      service: config.serviceName,
      version: "0.2.0",
      modules: [
        VENDORS_MODULE,
        CATALOG_MODULE,
        INVENTORY_MODULE,
        ORDERS_MODULE,
        ADMIN_MODULE,
        ASSISTANT_MODULE,
      ],
      requestId: req.requestId,
    });
  });

  app.use("/api/v1/catalog", catalogRouter);
  app.use("/api/v1/vendors", vendorsRouter);
  app.use("/api/v1/seller/products", sellerProductsRouter);
  app.use("/api/v1/seller/inventory", inventoryRouter);
  app.use("/api/v1/orders", ordersRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/assistant", assistantRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
