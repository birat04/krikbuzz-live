import { createApp } from "./app.js";
import { checkDatabaseHealth, disconnectDatabase } from "./config/db.js";
import { getEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { checkRedisHealth, disconnectRedis } from "./config/redis.js";

async function startServer() {
  const env = getEnv();

  await checkDatabaseHealth();
  await checkRedisHealth();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Krikbuzz API listening");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down API server");
    server.close(async () => {
      await Promise.all([disconnectDatabase(), disconnectRedis()]);
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch((err) => {
  logger.error({ err }, "Failed to start API server");
  process.exit(1);
});
