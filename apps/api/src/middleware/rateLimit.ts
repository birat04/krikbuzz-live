import type { NextFunction, Request, Response } from "express";
import crypto from "node:crypto";
import { getRedis } from "../config/redis.js";
import { AppError } from "./error.js";

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxRequests = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local count = redis.call('ZCARD', key)
if count >= maxRequests then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryMs = windowMs
  if oldest[2] then
    retryMs = math.max(1000, windowMs - (now - tonumber(oldest[2])))
  end
  return {0, math.ceil(retryMs / 1000)}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return {1, 0}
`;

export interface RateLimitOptions {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
  keyGenerator?: (req: Request) => string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { keyPrefix, maxRequests, windowSeconds, keyGenerator } = options;
  const windowMs = windowSeconds * 1000;

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const redis = getRedis();
      if (redis.status === "wait") {
        await redis.connect();
      }
      const identifier = keyGenerator
        ? keyGenerator(req)
        : req.ip || req.socket.remoteAddress || "unknown";
      const key = `rl:${keyPrefix}:${identifier}`;
      const now = Date.now();
      const member = `${now}:${crypto.randomUUID()}`;

      const result = (await redis.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(now),
        String(windowMs),
        String(maxRequests),
        member
      )) as [number, number];

      const [allowed, retryAfter] = result;
      if (!allowed) {
        next(
          new AppError(
            429,
            "RATE_LIMITED",
            "Too many requests. Please try again later.",
            Math.max(1, retryAfter)
          )
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
