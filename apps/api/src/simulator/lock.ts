import crypto from "node:crypto";
import { getRedis } from "../config/redis.js";

const RENEW_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
return 0
`;

const RELEASE_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

export class RedisDistributedLock {
  private readonly token: string;

  constructor(token?: string) {
    this.token = token ?? crypto.randomUUID();
  }

  async acquire(key: string, ttlMs: number): Promise<boolean> {
    const redis = getRedis();
    if (redis.status === "wait") {
      await redis.connect();
    }
    const res = await redis.set(key, this.token, "PX", ttlMs, "NX");
    return res === "OK";
  }

  async renew(key: string, ttlMs: number): Promise<boolean> {
    const redis = getRedis();
    if (redis.status === "wait") {
      await redis.connect();
    }
    const res = (await redis.eval(RENEW_LUA, 1, key, this.token, String(ttlMs))) as number;
    return res === 1;
  }

  async release(key: string): Promise<boolean> {
    const redis = getRedis();
    if (redis.status === "wait") {
      await redis.connect();
    }
    const res = (await redis.eval(RELEASE_LUA, 1, key, this.token)) as number;
    return res === 1;
  }
}
