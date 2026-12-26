import { Redis } from "ioredis";
import { getEnv } from "./env.js";

let redisClient: Redis | null = null;

export function getRedis(): Redis {
  if (!redisClient) {
    const env = getEnv();
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
  }
  return redisClient;
}

export async function checkRedisHealth(): Promise<boolean> {
  const redis = getRedis();
  if (redis.status === "wait") {
    await redis.connect();
  }
  const pong = await redis.ping();
  return pong === "PONG";
}

export async function disconnectRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}
