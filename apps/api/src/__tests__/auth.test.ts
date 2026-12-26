import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";
import { disconnectRedis, getRedis } from "../config/redis.js";
import { requireAuth, requireRole, type AuthenticatedRequest } from "../middleware/auth.js";
import { errorHandler } from "../middleware/error.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { seedDatabase } from "../db/seed.js";

describe("Phase 2: Authentication & RBAC", () => {
  const app = createApp();
  const testEmailPrefix = "phase2-test-";

  beforeAll(async () => {
    await seedDatabase();
  });

  beforeEach(async () => {
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: testEmailPrefix } },
    });
    const redis = getRedis();
    if (redis.status === "wait") {
      await redis.connect();
    }
    const keys = await redis.keys("rl:auth:*");
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  afterAll(async () => {
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: testEmailPrefix } },
    });
    const redis = getRedis();
    if (redis.status === "ready") {
      const keys = await redis.keys("rl:auth:*");
      if (keys.length > 0) await redis.del(...keys);
    }
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("signs up a new fan and ignores any role in the request body", async () => {
    const email = `${testEmailPrefix}fan1@example.com`;
    const res = await request(app).post("/api/auth/signup").send({
      email,
      password: "Password123!",
      name: "Test Fan",
      role: "admin",
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email,
      name: "Test Fan",
      role: "fan",
    });
  });

  it("rejects duplicate email signup with 409", async () => {
    const email = `${testEmailPrefix}dup@example.com`;
    await request(app).post("/api/auth/signup").send({
      email,
      password: "Password123!",
      name: "First User",
    });

    const res = await request(app).post("/api/auth/signup").send({
      email,
      password: "Password123!",
      name: "Second User",
    });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: "EMAIL_EXISTS",
        message: expect.any(String),
      },
    });
  });

  it("validates signup payload and returns 400 on invalid input", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      email: "not-an-email",
      password: "short",
      name: "A",
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("logs in an existing fan and rejects bad credentials with 401", async () => {
    const email = `${testEmailPrefix}login@example.com`;
    await request(app).post("/api/auth/signup").send({
      email,
      password: "Password123!",
      name: "Login Fan",
    });

    const okRes = await request(app).post("/api/auth/login").send({
      email,
      password: "Password123!",
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.token).toEqual(expect.any(String));
    expect(okRes.body.user.role).toBe("fan");

    const badPassRes = await request(app).post("/api/auth/login").send({
      email,
      password: "WrongPassword!",
    });
    expect(badPassRes.status).toBe(401);
    expect(badPassRes.body.error.code).toBe("INVALID_CREDENTIALS");

    const unknownRes = await request(app).post("/api/auth/login").send({
      email: `${testEmailPrefix}missing@example.com`,
      password: "Password123!",
    });
    expect(unknownRes.status).toBe(401);
  });

  it("logs in the seeded admin user with admin role", async () => {
    const env = getEnv();
    const res = await request(app).post("/api/auth/login").send({
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("admin");
    expect(res.body.user.email).toBe(env.ADMIN_EMAIL.toLowerCase());
  });

  it("enforces Bearer auth on /api/auth/me and invalidates tokens on logout", async () => {
    const unauthRes = await request(app).get("/api/auth/me");
    expect(unauthRes.status).toBe(401);

    const email = `${testEmailPrefix}logout@example.com`;
    const signupRes = await request(app).post("/api/auth/signup").send({
      email,
      password: "Password123!",
      name: "Logout Fan",
    });
    const token = signupRes.body.token as string;

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(email);

    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    const afterLogoutRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(afterLogoutRes.status).toBe(401);
  });

  it("enforces role-based access control (403 for fan on admin route)", async () => {
    const testApp = express();
    testApp.get(
      "/admin-only",
      requireAuth,
      requireRole("admin"),
      (req: AuthenticatedRequest, res) => {
        res.json({ ok: true, userId: req.user?.id });
      }
    );
    testApp.use(errorHandler);

    const fanRes = await request(app).post("/api/auth/signup").send({
      email: `${testEmailPrefix}rbac@example.com`,
      password: "Password123!",
      name: "RBAC Fan",
    });
    const fanToken = fanRes.body.token as string;

    const forbiddenRes = await request(testApp)
      .get("/admin-only")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe("FORBIDDEN");

    const env = getEnv();
    const adminRes = await request(app).post("/api/auth/login").send({
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    const adminToken = adminRes.body.token as string;

    const allowedRes = await request(testApp)
      .get("/admin-only")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.ok).toBe(true);
  });

  it("rate limits requests and returns 429 with Retry-After", async () => {
    const redis = getRedis();
    const keys = await redis.keys("rl:test-limit:*");
    if (keys.length > 0) await redis.del(...keys);

    const limitedApp = express();
    limitedApp.get(
      "/limited",
      createRateLimiter({ keyPrefix: "test-limit", maxRequests: 2, windowSeconds: 10 }),
      (_req, res) => res.json({ ok: true })
    );
    limitedApp.use(errorHandler);

    expect((await request(limitedApp).get("/limited")).status).toBe(200);
    expect((await request(limitedApp).get("/limited")).status).toBe(200);

    const blocked = await request(limitedApp).get("/limited");
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
  });
});
