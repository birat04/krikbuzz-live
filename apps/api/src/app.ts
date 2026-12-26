import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { checkDatabaseHealth } from "./config/db.js";
import { getEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { checkRedisHealth } from "./config/redis.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { aiRouter } from "./modules/ai/ai.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { chatRouter } from "./modules/chat/chat.routes.js";
import { leaderboardRouter } from "./modules/leaderboard/leaderboard.routes.js";
import { matchesRouter } from "./modules/matches/matches.routes.js";
import { predictionsRouter } from "./modules/predictions/predictions.routes.js";

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Origin not allowed by CORS"));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(pinoHttp({ logger }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/health/ready", async (_req, res) => {
    try {
      await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);
      res.json({ status: "ok", postgres: "up", redis: "up" });
    } catch (err) {
      logger.error({ err }, "Readiness check failed");
      res.status(503).json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Database or Redis is unavailable",
        },
      });
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/matches", matchesRouter);
  app.use("/api/matches/:id/predictions", predictionsRouter);
  app.use("/api/matches/:id/leaderboard", leaderboardRouter);
  app.use("/api/matches/:id/chat", chatRouter);
  app.use("/api/matches/:id", aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
