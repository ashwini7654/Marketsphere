import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { requestIdMiddleware } from "./middleware/requestId";
import { requestLoggerMiddleware } from "./middleware/requestLogger";
import { CATALOG_MODULE } from "./modules/catalog";
import { healthRouter } from "./modules/health/health.routes";
import { INVENTORY_MODULE } from "./modules/inventory";
import { ORDERS_MODULE } from "./modules/orders";
import { VENDORS_MODULE } from "./modules/vendors";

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
      version: "0.1.0",
      modules: [VENDORS_MODULE, CATALOG_MODULE, INVENTORY_MODULE, ORDERS_MODULE],
      requestId: req.requestId,
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
