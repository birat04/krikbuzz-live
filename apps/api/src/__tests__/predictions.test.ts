import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { disconnectRedis } from "../config/redis.js";
import { seedDatabase } from "../db/seed.js";
import {
  scoreCompletedOverTx,
  voidUnstartedOversTx,
} from "../modules/predictions/predictions.service.js";
import {
  bucketForRuns,
  rankLeaderboardEntries,
  scorePredictionBucket,
} from "../modules/predictions/scoring.js";
import { stepMatch } from "../simulator/runner.js";

describe("Phase 5: Predictions & Leaderboard", () => {
  const app = createApp();
  const emailPrefix = "phase5-";
  let fan1Token = "";
  let fan1Id = "";
  let fan2Token = "";
  let fan2Id = "";
  let fan3Token = "";
  let fan3Id = "";

  beforeAll(async () => {
    await seedDatabase();
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: emailPrefix } },
    });

    const u1 = await request(app).post("/api/auth/signup").send({
      email: `${emailPrefix}u1@example.com`,
      password: "Password123!",
      name: "Alpha Fan",
    });
    fan1Token = u1.body.token as string;
    fan1Id = u1.body.user.id as string;

    const u2 = await request(app).post("/api/auth/signup").send({
      email: `${emailPrefix}u2@example.com`,
      password: "Password123!",
      name: "Beta Fan",
    });
    fan2Token = u2.body.token as string;
    fan2Id = u2.body.user.id as string;

    const u3 = await request(app).post("/api/auth/signup").send({
      email: `${emailPrefix}u3@example.com`,
      password: "Password123!",
      name: "Gamma Fan",
    });
    fan3Token = u3.body.token as string;
    fan3Id = u3.body.user.id as string;
  });

  afterAll(async () => {
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: emailPrefix } },
    });
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("computes buckets, exact/adjacent/miss points, and shared-rank leaderboard", () => {
    expect(bucketForRuns(0)).toBe("0-5");
    expect(bucketForRuns(5)).toBe("0-5");
    expect(bucketForRuns(6)).toBe("6-10");
    expect(bucketForRuns(10)).toBe("6-10");
    expect(bucketForRuns(11)).toBe("11+");

    expect(scorePredictionBucket("6-10", "6-10")).toEqual({ points: 10, isExact: true });
    expect(scorePredictionBucket("0-5", "6-10")).toEqual({ points: 3, isExact: false });
    expect(scorePredictionBucket("11+", "6-10")).toEqual({ points: 3, isExact: false });
    expect(scorePredictionBucket("0-5", "11+")).toEqual({ points: 0, isExact: false });
    expect(scorePredictionBucket("11+", "0-5")).toEqual({ points: 0, isExact: false });

    const ranked = rankLeaderboardEntries([
      { userId: "u1", name: "Alice", points: 13, exactPredictions: 1, totalPredictions: 2 },
      { userId: "u2", name: "Bob", points: 13, exactPredictions: 1, totalPredictions: 3 },
      { userId: "u3", name: "Cara", points: 13, exactPredictions: 0, totalPredictions: 4 },
      { userId: "u4", name: "Dan", points: 3, exactPredictions: 0, totalPredictions: 1 },
    ]);

    expect(ranked.map((r) => ({ name: r.name, rank: r.rank }))).toEqual([
      { name: "Alice", rank: 1 },
      { name: "Bob", rank: 1 },
      { name: "Cara", rank: 3 },
      { name: "Dan", rank: 4 },
    ]);
  });

  it("enforces auth, rejects duplicates and concurrent duplicate predictions with 409", async () => {
    const unauth = await request(app)
      .post("/api/matches/demo/predictions")
      .send({ innings: 1, over: 15, bucket: "6-10" });
    expect(unauth.status).toBe(401);

    const prisma = getPrisma();
    let match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    let simState = match.simState as { over?: number } | null;
    if ((simState?.over ?? 1) >= match.oversPerInnings) {
      const startInnings = match.currentInnings;
      for (let i = 0; i < 15 && match.currentInnings === startInnings; i++) {
        await stepMatch("demo");
        match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
      }
      simState = match.simState as { over?: number } | null;
    }
    const targetInnings = match.currentInnings;
    const targetOver = match.oversPerInnings;

    const [r1, r2] = await Promise.all([
      request(app)
        .post("/api/matches/demo/predictions")
        .set("Authorization", `Bearer ${fan1Token}`)
        .send({ innings: targetInnings, over: targetOver, bucket: "6-10" }),
      request(app)
        .post("/api/matches/demo/predictions")
        .set("Authorization", `Bearer ${fan1Token}`)
        .send({ innings: targetInnings, over: targetOver, bucket: "11+" }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const dup = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan1Token}`)
      .send({ innings: targetInnings, over: targetOver, bucket: "0-5" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("PREDICTION_EXISTS");
  });

  it("enforces lock boundary once the first ball of an over is committed", async () => {
    const prisma = getPrisma();
    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const state = match.simState as { over?: number } | null;

    // Advance until we are at the start of a fresh over (no balls committed for nextOver yet)
    let currentInnings = match.currentInnings;
    let currentOver = state?.over ?? 1;
    // Step until currentOver has at least 1 ball, then predict currentOver + 1
    let existingInCurrent = await prisma.ball.count({
      where: { matchId: "demo", innings: currentInnings, over: currentOver },
    });
    if (existingInCurrent === 0) {
      await stepMatch("demo");
      const refreshed = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
      currentInnings = refreshed.currentInnings;
      currentOver = (refreshed.simState as { over: number }).over;
      existingInCurrent = await prisma.ball.count({
        where: { matchId: "demo", innings: currentInnings, over: currentOver },
      });
    }
    expect(existingInCurrent).toBeGreaterThan(0);

    // Current over is already locked
    const lockedRes = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan2Token}`)
      .send({ innings: currentInnings, over: currentOver, bucket: "0-5" });
    expect(lockedRes.status).toBe(409);
    expect(lockedRes.body.error.code).toBe("PREDICTION_LOCKED");

    // Next over (if <= 20) is open until its first delivery
    const nextOver = currentOver < 20 ? currentOver + 1 : 1;
    const nextInnings = currentOver < 20 ? currentInnings : currentInnings + 1;

    const openRes = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan2Token}`)
      .send({ innings: nextInnings, over: nextOver, bucket: "6-10" });
    expect(openRes.status).toBe(201);

    // Step until first ball of (nextInnings, nextOver) is committed
    let guard = 0;
    while (guard < 25) {
      guard += 1;
      const b = await stepMatch("demo");
      if (b.innings === nextInnings && b.over === nextOver) {
        break;
      }
    }

    // Now (nextInnings, nextOver) must be locked for fan3
    const afterFirstBall = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan3Token}`)
      .send({ innings: nextInnings, over: nextOver, bucket: "6-10" });
    expect(afterFirstBall.status).toBe(409);
    expect(afterFirstBall.body.error.code).toBe("PREDICTION_LOCKED");
  });

  it("scores overs idempotently, voids unstarted overs, and serves ranked leaderboard", async () => {
    const prisma = getPrisma();
    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const latestBall = await prisma.ball.findFirstOrThrow({
      where: { matchId: "demo" },
      orderBy: { seq: "desc" },
    });

    const overBalls = await prisma.ball.findMany({
      where: {
        matchId: "demo",
        innings: latestBall.innings,
        over: latestBall.over,
      },
      select: { runs: true },
    });
    const actualRuns = overBalls.reduce((s, b) => s + b.runs, 0);
    const actualBucket = bucketForRuns(actualRuns);

    // Clean any previous predictions for these test users on this over
    await prisma.prediction.deleteMany({
      where: {
        userId: { in: [fan1Id, fan2Id, fan3Id] },
        matchId: "demo",
        innings: latestBall.innings,
        over: latestBall.over,
      },
    });

    await prisma.prediction.createMany({
      data: [
        {
          userId: fan1Id,
          matchId: "demo",
          innings: latestBall.innings,
          over: latestBall.over,
          bucket: actualBucket,
        },
        {
          userId: fan2Id,
          matchId: "demo",
          innings: latestBall.innings,
          over: latestBall.over,
          bucket: actualBucket,
        },
        {
          userId: fan3Id,
          matchId: "demo",
          innings: latestBall.innings,
          over: latestBall.over,
          bucket: actualBucket === "6-10" ? "0-5" : "6-10",
        },
      ],
    });

    // Score twice to verify idempotency
    await prisma.$transaction(async (tx) => {
      await scoreCompletedOverTx(tx, "demo", latestBall.innings, latestBall.over);
      await scoreCompletedOverTx(tx, "demo", latestBall.innings, latestBall.over);
    });

    // Create an unstarted over prediction and void it
    const unstartedOver = Math.max(latestBall.over + 1, match.oversPerInnings);
    await prisma.prediction.upsert({
      where: {
        userId_matchId_innings_over: {
          userId: fan3Id,
          matchId: "demo",
          innings: latestBall.innings,
          over: unstartedOver,
        },
      },
      update: {},
      create: {
        userId: fan3Id,
        matchId: "demo",
        innings: latestBall.innings,
        over: unstartedOver,
        bucket: "11+",
      },
    });

    const voidedCount = await prisma.$transaction((tx) =>
      voidUnstartedOversTx(tx, "demo", latestBall.innings, latestBall.over)
    );
    expect(voidedCount).toBeGreaterThanOrEqual(1);

    const lbRes = await request(app).get("/api/matches/demo/leaderboard");
    expect(lbRes.status).toBe(200);
    const lb = lbRes.body.leaderboard as Array<{
      userId: string;
      rank: number;
      points: number;
      exactPredictions: number;
    }>;

    const e1 = lb.find((e) => e.userId === fan1Id);
    const e2 = lb.find((e) => e.userId === fan2Id);
    const e3 = lb.find((e) => e.userId === fan3Id);
    expect(e1?.points).toBe(10);
    expect(e2?.points).toBe(10);
    expect(e1?.rank).toBe(e2?.rank);
    expect(e3?.points).toBe(3);
    expect(e3!.rank).toBeGreaterThan(e1!.rank);

    const myRes = await request(app)
      .get("/api/matches/demo/predictions/me")
      .set("Authorization", `Bearer ${fan3Token}`);
    expect(myRes.status).toBe(200);
    const voidedPred = (
      myRes.body.predictions as Array<{
        over: number;
        result: { isVoid: boolean; points: number } | null;
      }>
    ).find((p) => p.over === unstartedOver);
    expect(voidedPred?.result?.isVoid).toBe(true);
    expect(voidedPred?.result?.points).toBe(0);
  });
});
