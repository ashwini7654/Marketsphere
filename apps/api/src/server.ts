import { createApp } from "./app";
import { config } from "./config/env";
import { closeRuntimeDb } from "./db";

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(
    JSON.stringify({
      level: "info",
      service: config.serviceName,
      message: `listening on http://localhost:${config.port}`,
      environment: config.nodeEnv,
    }),
  );
});

function shutdown(signal: string): void {
  console.log(
    JSON.stringify({
      level: "info",
      service: config.serviceName,
      message: `received ${signal}, shutting down`,
    }),
  );
  server.close(() => {
    void closeRuntimeDb().finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
