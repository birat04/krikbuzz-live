import { pino } from "pino";
import { getEnv } from "./env.js";

export function createLogger() {
  const env = getEnv();
  return pino({
    level: env.NODE_ENV === "test" ? "silent" : env.NODE_ENV === "production" ? "info" : "debug",
    redact: {
      paths: [
        "req.headers.authorization",
        "password",
        "token",
        "*.password",
        "*.token",
        "*.apiKey",
      ],
      remove: true,
    },
  });
}

export const logger = createLogger();
