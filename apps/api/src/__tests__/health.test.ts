import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { checkDatabaseHealth, disconnectDatabase } from "../config/db.js";
import { parseEnv } from "../config/env.js";
import { checkRedisHealth, disconnectRedis } from "../config/redis.js";

describe("Phase 1: API & Infrastructure", () => {
  afterAll(async () => {
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("fails with a clear message when required env variables are missing", () => {
    expect(() => parseEnv({})).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({})).toThrow(/REDIS_URL/);
    expect(() => parseEnv({})).toThrow(/JWT_SECRET/);
  });

  it("GET /api/health returns { status: 'ok' }", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("connects to PostgreSQL and Redis", async () => {
    await expect(checkDatabaseHealth()).resolves.toBe(true);
    await expect(checkRedisHealth()).resolves.toBe(true);
  });

  it("GET /api/health/ready returns postgres and redis status", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", postgres: "up", redis: "up" });
  });
});
