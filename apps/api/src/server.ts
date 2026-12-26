import http from "node:http";
import { createApp } from "./app.js";
import { checkDatabaseHealth, disconnectDatabase, getPrisma } from "./config/db.js";
import { getEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { checkRedisHealth, disconnectRedis } from "./config/redis.js";
import { seedDatabase } from "./db/seed.js";
import {
  ensureCommentaryHook,
  startCommentaryWorker,
  stopCommentaryWorkerAndQueue,
} from "./modules/ai/commentary.queue.js";
import { simulatorManager } from "./simulator/runner.js";
import { matchPubSub } from "./websocket/pubsub.js";
import { createWebSocketServer } from "./websocket/server.js";

async function startServer() {
  const env = getEnv();

  await checkDatabaseHealth();
  await checkRedisHealth();

  const prisma = getPrisma();
  const demoMatch = await prisma.match.findUnique({ where: { id: "demo" } });
  if (!demoMatch) {
    await seedDatabase();
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  const wsServer = createWebSocketServer(httpServer);
  ensureCommentaryHook();

  httpServer.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Krikbuzz API & WS listening");
  });

  if (env.NODE_ENV !== "test") {
    startCommentaryWorker();
    await simulatorManager.start("demo");
  }

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down API & WS server");
    await simulatorManager.stopAllLocal();
    await stopCommentaryWorkerAndQueue();
    await wsServer.close();
    await matchPubSub.disconnect();
    httpServer.close(async () => {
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
