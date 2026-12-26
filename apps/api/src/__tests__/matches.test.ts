import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";
import { disconnectRedis, getRedis } from "../config/redis.js";
import { seedDatabase } from "../db/seed.js";
import { simulatorManager } from "../simulator/runner.js";

describe("Phase 3: Match APIs & Simulator", () => {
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

    const fanEmail = "phase3-fan@example.com";
    const prisma = getPrisma();
    await prisma.user.deleteMany({ where: { email: fanEmail } });

    const fanSignup = await request(app).post("/api/auth/signup").send({
      email: fanEmail,
      password: "Password123!",
      name: "Phase 3 Fan",
    });
    fanToken = fanSignup.body.token as string;
  });

  beforeEach(async () => {
    await simulatorManager.stop("demo").catch(() => {});
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    await redis.del("sim:lock:demo");
  });

  afterAll(async () => {
    await simulatorManager.stop("demo").catch(() => {});
    const prisma = getPrisma();
    await prisma.user.deleteMany({ where: { email: "phase3-fan@example.com" } });
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("GET /api/matches lists seeded Country and Club live matches with scoreboard", async () => {
    const res = await request(app).get("/api/matches");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    const ids = (res.body.matches as Array<{ id: string }>).map((m) => m.id);
    expect(ids).toEqual(
      expect.arrayContaining(["demo", "bhr-aur-odi", "alb-ind-t20", "cap-syd-club"])
    );
    const demo = res.body.matches.find((m: { id: string }) => m.id === "demo");
    expect(demo.homeTeam.shortName).toBe("BLR");
    expect(demo.awayTeam.shortName).toBe("MUM");

    const hlRes = await request(app).get("/api/matches/demo/highlights");
    expect(hlRes.status).toBe(200);
    expect(Array.isArray(hlRes.body.highlights)).toBe(true);
  });

  it("GET /api/matches/:id returns match detail or 404 for unknown match", async () => {
    const res = await request(app).get("/api/matches/demo");
    expect(res.status).toBe(200);
    expect(res.body.match.id).toBe("demo");
    expect(res.body.match.scoreboard).toBeDefined();

    const missing = await request(app).get("/api/matches/non-existent");
    expect(missing.status).toBe(404);
  });

  it("requires admin role for POST /api/matches/:id/simulate", async () => {
    const unauth = await request(app).post("/api/matches/demo/simulate").send({});
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ action: "step" });
    expect(forbidden.status).toBe(403);
  });

  it("steps simulator, persists balls with increasing seq, and supports balls?since=N", async () => {
    const beforeBalls = await request(app).get("/api/matches/demo/balls");
    expect(beforeBalls.status).toBe(200);
    const initialCount = beforeBalls.body.balls.length as number;
    const lastSeqBefore =
      initialCount > 0 ? (beforeBalls.body.balls[initialCount - 1].seq as number) : 0;

    const step1 = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "step" });
    expect(step1.status).toBe(200);
    expect(step1.body.ball.seq).toBe(lastSeqBefore + 1);

    const step2 = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "step" });
    expect(step2.status).toBe(200);
    expect(step2.body.ball.seq).toBe(lastSeqBefore + 2);

    const sinceRes = await request(app).get(
      `/api/matches/demo/balls?since=${lastSeqBefore}`
    );
    expect(sinceRes.status).toBe(200);
    expect(sinceRes.body.balls).toHaveLength(2);
    expect(sinceRes.body.balls[0].seq).toBe(lastSeqBefore + 1);
    expect(sinceRes.body.balls[1].seq).toBe(lastSeqBefore + 2);

    const invalidSince = await request(app).get("/api/matches/demo/balls?since=-5");
    expect(invalidSince.status).toBe(400);
  });

  it("starts with empty body without creating duplicate loops and stops cleanly", async () => {
    const start1 = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(start1.status).toBe(200);
    expect(start1.body.status).toBe("running");
    expect(start1.body.alreadyRunning).toBe(false);

    const start2 = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "start" });
    expect(start2.status).toBe(200);
    expect(start2.body.alreadyRunning).toBe(true);

    const stop = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "stop" });
    expect(stop.status).toBe(200);
    expect(stop.body.status).toBe("stopped");
  });
});
