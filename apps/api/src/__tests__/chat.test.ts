import http from "node:http";
import request from "supertest";
import { WebSocket } from "ws";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { disconnectRedis, getRedis } from "../config/redis.js";
import { seedDatabase } from "../db/seed.js";
import { setModerationHandlerForTest } from "../modules/ai/gemini.client.js";
import { matchPubSub } from "../websocket/pubsub.js";
import { createWebSocketServer } from "../websocket/server.js";

describe("Phase 6: Chat, Moderation & Rate Limiting", () => {
  const app = createApp();
  const emailPrefix = "phase6-";
  let fanToken = "";
  let fanId = "";

  beforeAll(async () => {
    await seedDatabase();
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: emailPrefix } },
    });

    const signup = await request(app).post("/api/auth/signup").send({
      email: `${emailPrefix}fan@example.com`,
      password: "Password123!",
      name: "Chat Fan",
    });
    fanToken = signup.body.token as string;
    fanId = signup.body.user.id as string;
  });

  beforeEach(async () => {
    setModerationHandlerForTest(async () => ({ allowed: true }));
    const prisma = getPrisma();
    await prisma.chatMessage.deleteMany({ where: { userId: fanId } });
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    await redis.del(`rl:chat:${fanId}`);
  });

  afterAll(async () => {
    setModerationHandlerForTest(null);
    const prisma = getPrisma();
    await prisma.user.deleteMany({
      where: { email: { startsWith: emailPrefix } },
    });
    await matchPubSub.disconnect();
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("persists approved messages, broadcasts over WS, and returns history", async () => {
    const httpServer = http.createServer(app);
    const wsServer = createWebSocketServer(httpServer, { gapCheckIntervalMs: 5000 });
    await new Promise<void>((r) => httpServer.listen(0, "127.0.0.1", () => r()));
    const addr = httpServer.address();
    if (!addr || typeof addr === "string") throw new Error("Bad addr");

    const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?matchId=demo&since=99999999`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    const chatPromise = new Promise<{ type: string; text: string; userName: string }>(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("WS chat timeout")), 3000);
        ws.on("message", (raw) => {
          const parsed = JSON.parse(raw.toString());
          if (parsed.type === "chat") {
            clearTimeout(timer);
            resolve(parsed);
          }
        });
      }
    );

    const postRes = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "What a cracking boundary!" });

    expect(postRes.status).toBe(201);
    expect(postRes.body.message.text).toBe("What a cracking boundary!");

    const wsEvent = await chatPromise;
    expect(wsEvent.type).toBe("chat");
    expect(wsEvent.text).toBe("What a cracking boundary!");
    expect(wsEvent.userName).toBe("Chat Fan");

    const historyRes = await request(app).get("/api/matches/demo/chat");
    expect(historyRes.status).toBe(200);
    expect(
      (historyRes.body.messages as Array<{ text: string }>).some(
        (m) => m.text === "What a cracking boundary!"
      )
    ).toBe(true);

    ws.close();
    await wsServer.close();
    await new Promise<void>((r) => httpServer.close(() => r()));
  });

  it("rejects abusive content with 422 and does not persist", async () => {
    setModerationHandlerForTest(async () => ({
      allowed: false,
      reason: "Abusive language",
    }));

    const res = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "abusive message" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ABUSIVE_CONTENT");

    const prisma = getPrisma();
    const count = await prisma.chatMessage.count({ where: { userId: fanId } });
    expect(count).toBe(0);
  });

  it("returns 503 when moderation is unavailable and never stores unmoderated text", async () => {
    setModerationHandlerForTest(async () => {
      throw new Error("Gemini API down");
    });

    const res = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "hello world" });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("MODERATION_UNAVAILABLE");

    const prisma = getPrisma();
    const count = await prisma.chatMessage.count({ where: { userId: fanId } });
    expect(count).toBe(0);
  });

  it("validates 1-300 chars before rate limit and enforces 5 msgs / 10s with 429 + Retry-After", async () => {
    // Empty and >300 chars should fail validation (400) without consuming quota
    const emptyRes = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "   " });
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "a".repeat(301) });
    expect(tooLongRes.status).toBe(400);

    // 5 valid messages succeed
    for (let i = 1; i <= 5; i++) {
      const ok = await request(app)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${fanToken}`)
        .send({ text: `Message ${i}` });
      expect(ok.status).toBe(201);
    }

    // 6th message within 10s is rate-limited
    const limited = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "Message 6" });
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
    expect(limited.body.error.code).toBe("RATE_LIMITED");
  });
});
