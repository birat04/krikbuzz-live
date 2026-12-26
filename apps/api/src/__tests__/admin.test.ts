import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";
import { disconnectRedis } from "../config/redis.js";
import { seedDatabase } from "../db/seed.js";

describe("Phase 8: Admin Overview API", () => {
  const app = createApp();
  let adminToken = "";
  let fanToken = "";

  beforeAll(async () => {
    await seedDatabase();
    const env = getEnv();
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    adminToken = adminLogin.body.token as string;

    const prisma = getPrisma();
    await prisma.user.deleteMany({ where: { email: "phase8-fan@example.com" } });
    const fanSignup = await request(app).post("/api/auth/signup").send({
      email: "phase8-fan@example.com",
      password: "Password123!",
      name: "Phase 8 Fan",
    });
    fanToken = fanSignup.body.token as string;
  });

  afterAll(async () => {
    const prisma = getPrisma();
    await prisma.user.deleteMany({ where: { email: "phase8-fan@example.com" } });
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("enforces admin role on GET /api/admin/overview and returns stats", async () => {
    const unauth = await request(app).get("/api/admin/overview");
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(forbidden.status).toBe(403);

    const ok = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body.users)).toBe(true);
    expect(Array.isArray(ok.body.recentChat)).toBe(true);
    expect(ok.body.predictionStats).toBeDefined();
    expect(Array.isArray(ok.body.matches)).toBe(true);
  });
});
