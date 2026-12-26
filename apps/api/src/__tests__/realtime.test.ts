import http from "node:http";
import { WebSocket } from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WS_CLOSE_CODES, type BallEvent } from "@krikbuzz/shared";
import { createApp } from "../app.js";
import { disconnectDatabase, getPrisma } from "../config/db.js";
import { disconnectRedis } from "../config/redis.js";
import { seedDatabase } from "../db/seed.js";
import { stepMatch } from "../simulator/runner.js";
import { matchPubSub } from "../websocket/pubsub.js";
import { createWebSocketServer } from "../websocket/server.js";

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
}

function collectBalls(
  ws: WebSocket,
  count: number,
  timeoutMs = 5000
): Promise<BallEvent[]> {
  return new Promise((resolve, reject) => {
    const received: BallEvent[] = [];
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for ${count} balls (received ${received.length})`
        )
      );
    }, timeoutMs);

    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString()) as BallEvent;
      if (parsed.type === "ball") {
        received.push(parsed);
        if (received.length >= count) {
          clearTimeout(timer);
          ws.off("message", onMsg);
          resolve(received);
        }
      }
    };

    ws.on("message", onMsg);
  });
}

describe("Phase 4: WebSocket Realtime, Replay, Gap Repair & Slow Consumer", () => {
  let httpServer: http.Server;
  let wsServer: ReturnType<typeof createWebSocketServer>;
  let wsUrl = "";

  beforeAll(async () => {
    await seedDatabase();
    const app = createApp();
    httpServer = http.createServer(app);
    wsServer = createWebSocketServer(httpServer, {
      gapCheckIntervalMs: 150,
      pingIntervalMs: 5000,
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = httpServer.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind test HTTP server");
    }
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  });

  afterAll(async () => {
    await wsServer.close();
    await matchPubSub.disconnect();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  });

  it("replays missed balls in order and delivers live balls to multiple clients", async () => {
    const prisma = getPrisma();
    const matchBefore = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const baseSeq = matchBefore.lastSeq;

    // Step 2 balls before connecting
    const b1 = await stepMatch("demo");
    const b2 = await stepMatch("demo");
    expect(b1.seq).toBe(baseSeq + 1);
    expect(b2.seq).toBe(baseSeq + 2);

    const c1 = new WebSocket(`${wsUrl}?matchId=demo&since=${baseSeq}`);
    const c2 = new WebSocket(`${wsUrl}?matchId=demo&since=${baseSeq}`);

    const c1Promise = collectBalls(c1, 4);
    const c2Promise = collectBalls(c2, 4);

    await Promise.all([waitForOpen(c1), waitForOpen(c2)]);

    // Step 2 more balls while connected
    const b3 = await stepMatch("demo");
    const b4 = await stepMatch("demo");

    const [c1Balls, c2Balls] = await Promise.all([c1Promise, c2Promise]);
    expect(c1Balls.map((b) => b.seq)).toEqual([b1.seq, b2.seq, b3.seq, b4.seq]);
    expect(c2Balls.map((b) => b.seq)).toEqual([b1.seq, b2.seq, b3.seq, b4.seq]);

    c1.close();
    c2.close();
  });

  it("handles reconnect with since=<lastSeq> without duplicates", async () => {
    const prisma = getPrisma();
    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const startSeq = match.lastSeq;

    const c1 = new WebSocket(`${wsUrl}?matchId=demo&since=${startSeq}`);
    const firstBallPromise = collectBalls(c1, 1);
    await waitForOpen(c1);

    const live1 = await stepMatch("demo");
    const [got1] = await firstBallPromise;
    expect(got1?.seq).toBe(live1.seq);
    c1.close();

    // Missed while disconnected
    const missed1 = await stepMatch("demo");
    const missed2 = await stepMatch("demo");

    // Reconnect with since = live1.seq
    const c2 = new WebSocket(`${wsUrl}?matchId=demo&since=${live1.seq}`);
    const reconnectPromise = collectBalls(c2, 2);
    await waitForOpen(c2);

    const replayed = await reconnectPromise;
    expect(replayed.map((b) => b.seq)).toEqual([missed1.seq, missed2.seq]);
    c2.close();
  });

  it("handles balls inserted during replay-to-live handoff without gaps or duplicates", async () => {
    const prisma = getPrisma();
    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const startSeq = match.lastSeq;

    // Create 5 stored balls to replay
    for (let i = 0; i < 5; i++) {
      await stepMatch("demo");
    }

    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=${startSeq}`);
    const allBallsPromise = collectBalls(ws, 8);
    await waitForOpen(ws);

    // Concurrently step 3 more balls right during/after handoff
    await stepMatch("demo");
    await stepMatch("demo");
    await stepMatch("demo");

    const balls = await allBallsPromise;
    const seqs = balls.map((b) => b.seq);
    expect(seqs).toEqual([
      startSeq + 1,
      startSeq + 2,
      startSeq + 3,
      startSeq + 4,
      startSeq + 5,
      startSeq + 6,
      startSeq + 7,
      startSeq + 8,
    ]);
    ws.close();
  });

  it("repairs lost Pub/Sub messages and missing final balls from PostgreSQL", async () => {
    const prisma = getPrisma();
    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    const startSeq = match.lastSeq;

    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=${startSeq}`);
    const expectThreePromise = collectBalls(ws, 3);
    await waitForOpen(ws);

    // Wait a tick for live phase
    await new Promise((r) => setTimeout(r, 80));

    // Simulate a lost Pub/Sub message by inserting directly into Postgres without publishing
    const currentInnings = await prisma.innings.findUniqueOrThrow({
      where: {
        matchId_inningsNumber: {
          matchId: "demo",
          inningsNumber: match.currentInnings,
        },
      },
    });
    const unpubSeq = startSeq + 1;
    await prisma.$transaction([
      prisma.ball.create({
        data: {
          matchId: "demo",
          inningsId: currentInnings.id,
          seq: unpubSeq,
          innings: match.currentInnings,
          over: 1,
          ball: 1,
          runs: 2,
          runsOffBat: 2,
          extras: 0,
          isLegal: true,
        },
      }),
      prisma.match.update({
        where: { id: "demo" },
        data: { lastSeq: unpubSeq },
      }),
    ]);

    // Step another ball (publishes unpubSeq + 1, triggering immediate gap repair for unpubSeq)
    const publishedBall = await stepMatch("demo");
    expect(publishedBall.seq).toBe(unpubSeq + 1);

    // Insert one more unpublished final ball; periodic Match.lastSeq check should repair it
    const finalUnpubSeq = unpubSeq + 2;
    await prisma.$transaction([
      prisma.ball.create({
        data: {
          matchId: "demo",
          inningsId: currentInnings.id,
          seq: finalUnpubSeq,
          innings: match.currentInnings,
          over: 1,
          ball: 2,
          runs: 4,
          runsOffBat: 4,
          extras: 0,
          isLegal: true,
        },
      }),
      prisma.match.update({
        where: { id: "demo" },
        data: { lastSeq: finalUnpubSeq },
      }),
    ]);

    const repairedBalls = await expectThreePromise;
    expect(repairedBalls.map((b) => b.seq)).toEqual([
      unpubSeq,
      unpubSeq + 1,
      finalUnpubSeq,
    ]);
    ws.close();
  });

  it("closes slow consumers with WS_CLOSE_CODES.SLOW_CONSUMER (4008)", async () => {
    const app = createApp();
    const slowHttp = http.createServer(app);
    const slowWss = createWebSocketServer(slowHttp, {
      maxQueueSize: 2,
      gapCheckIntervalMs: 5000,
    });

    await new Promise<void>((resolve) => {
      slowHttp.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = slowHttp.address();
    if (!addr || typeof addr === "string") throw new Error("Bad addr");

    const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?matchId=demo&since=0`);
    const closePromise = new Promise<number>((resolve) => {
      ws.once("close", (code) => resolve(code));
    });

    await waitForOpen(ws);
    // Flood live events to overflow maxQueueSize = 2
    for (let i = 0; i < 10; i++) {
      await matchPubSub.publish("demo", {
        type: "chat",
        id: `flood-${i}`,
        matchId: "demo",
        userId: "u1",
        userName: "Fan",
        text: "flood",
        createdAt: new Date().toISOString(),
      });
    }

    const closeCode = await closePromise;
    expect(closeCode).toBe(WS_CLOSE_CODES.SLOW_CONSUMER);

    await slowWss.close();
    await new Promise<void>((resolve) => slowHttp.close(() => resolve()));
  });

  it("rejects WebSocket upgrade from disallowed Origin", async () => {
    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=0`, {
      headers: { Origin: "https://evil.example.com" },
    });

    const errPromise = new Promise<Error>((resolve) => {
      ws.once("error", resolve);
    });
    const err = await errPromise;
    expect(err.message).toMatch(/403/);
  });
});
