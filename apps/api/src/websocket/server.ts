import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  WS_CLOSE_CODES,
  type BallEvent,
  type WsServerEvent,
} from "@krikbuzz/shared";
import { getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ensureBallPubSubHook, matchPubSub } from "./pubsub.js";

export interface WsServerOptions {
  pingIntervalMs?: number;
  gapCheckIntervalMs?: number;
  maxQueueSize?: number;
  maxBufferedAmountBytes?: number;
}

function toBallEvent(
  row: {
    matchId: string;
    seq: number;
    innings: number;
    over: number;
    ball: number;
    runs: number;
    runsOffBat: number;
    extras: number;
    extraType: string | null;
    isLegal: boolean;
    isFreeHit: boolean;
    wicket: boolean;
    wicketType: string | null;
    strikerId: string | null;
    bowlerId: string | null;
  },
  playerNames: ReadonlyMap<string, string>
): BallEvent {
  return {
    type: "ball",
    seq: row.seq,
    matchId: row.matchId,
    innings: row.innings,
    over: row.over,
    ball: row.ball,
    runs: row.runs,
    wicket: row.wicket,
    runsOffBat: row.runsOffBat,
    extras: row.extras,
    extraType: row.extraType,
    isLegal: row.isLegal,
    isFreeHit: row.isFreeHit,
    wicketType: row.wicketType,
    strikerName: row.strikerId ? playerNames.get(row.strikerId) : undefined,
    bowlerName: row.bowlerId ? playerNames.get(row.bowlerId) : undefined,
  };
}

export function createWebSocketServer(
  httpServer: HttpServer,
  options: WsServerOptions = {}
) {
  ensureBallPubSubHook();

  const env = getEnv();
  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  const pingIntervalMs = options.pingIntervalMs ?? 25_000;
  const gapCheckIntervalMs = options.gapCheckIntervalMs ?? 3_000;
  const maxQueueSize = options.maxQueueSize ?? 500;
  const maxBufferedAmountBytes = options.maxBufferedAmountBytes ?? 1024 * 1024;

  const wss = new WebSocketServer({ noServer: true });

  const upgradeHandler = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      logger.warn({ origin }, "Rejected WebSocket connection from disallowed origin");
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  };

  httpServer.on("upgrade", upgradeHandler);

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    void handleConnection(ws, req, {
      pingIntervalMs,
      gapCheckIntervalMs,
      maxQueueSize,
      maxBufferedAmountBytes,
    });
  });

  return {
    wss,
    close: async () => {
      httpServer.off("upgrade", upgradeHandler);
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}

async function handleConnection(
  ws: WebSocket,
  req: IncomingMessage,
  opts: Required<WsServerOptions>
): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const matchId = url.searchParams.get("matchId") ?? "demo";
  const rawSince = url.searchParams.get("since") ?? "0";
  const since = Number(rawSince);

  if (!matchId || !Number.isInteger(since) || since < 0) {
    ws.close(WS_CLOSE_CODES.INVALID_PARAMS, "Invalid matchId or since parameter");
    return;
  }

  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: { include: { players: true } },
      awayTeam: { include: { players: true } },
    },
  });

  if (!match) {
    ws.close(WS_CLOSE_CODES.MATCH_NOT_FOUND, `Match '${matchId}' not found`);
    return;
  }

  const playerNames = new Map<string, string>();
  for (const p of match.homeTeam.players) playerNames.set(p.id, p.name);
  for (const p of match.awayTeam.players) playerNames.set(p.id, p.name);

  let closed = false;
  let isAlive = true;
  let phase: "buffering" | "live" = "buffering";
  let lastSent = since;
  let pendingQueueCount = 0;
  const handoffBuffer: WsServerEvent[] = [];

  let unsubscribe: (() => Promise<void>) | null = null;
  let pingTimer: NodeJS.Timeout | null = null;
  let gapTimer: NodeJS.Timeout | null = null;

  // Serializes all sends & gap-repair DB reads per connection
  let sendChain: Promise<void> = Promise.resolve();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (pingTimer) clearInterval(pingTimer);
    if (gapTimer) clearInterval(gapTimer);
    if (unsubscribe) {
      void unsubscribe();
      unsubscribe = null;
    }
  };

  const closeAsSlowConsumer = () => {
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    logger.warn(
      { matchId, pendingQueueCount, bufferedAmount: ws.bufferedAmount },
      "Closing slow WebSocket consumer"
    );
    ws.close(
      WS_CLOSE_CODES.SLOW_CONSUMER,
      "Slow consumer: outbound queue or buffer limit exceeded"
    );
    cleanup();
  };

  const safeSendEvent = (event: WsServerEvent): boolean => {
    if (closed || ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > opts.maxBufferedAmountBytes) {
      closeAsSlowConsumer();
      return false;
    }
    ws.send(JSON.stringify(event));
    if (event.type === "ball") {
      lastSent = event.seq;
    }
    return true;
  };

  const fetchAndSendRange = async (fromExclusive: number, toInclusive?: number) => {
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    const rows = await prisma.ball.findMany({
      where: {
        matchId,
        seq:
          toInclusive !== undefined
            ? { gt: fromExclusive, lte: toInclusive }
            : { gt: fromExclusive },
      },
      orderBy: { seq: "asc" },
    });

    for (const row of rows) {
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      if (row.seq <= lastSent) continue;
      if (!safeSendEvent(toBallEvent(row, playerNames))) return;
    }
  };

  const processEvent = async (event: WsServerEvent) => {
    if (closed || ws.readyState !== WebSocket.OPEN) return;

    if (event.type === "ball") {
      if (event.seq <= lastSent) {
        return; // Deduplicate
      }
      if (event.seq > lastSent + 1) {
        // Gap detected: fetch missing balls from PostgreSQL before sending this ball
        await fetchAndSendRange(lastSent, event.seq - 1);
        if (closed || event.seq <= lastSent) return;
      }
      safeSendEvent(event);
      return;
    }

    safeSendEvent(event);
  };

  const enqueueSerialized = (fn: () => Promise<void>) => {
    if (closed) return;
    if (
      pendingQueueCount >= opts.maxQueueSize ||
      ws.bufferedAmount > opts.maxBufferedAmountBytes
    ) {
      closeAsSlowConsumer();
      return;
    }
    pendingQueueCount += 1;
    sendChain = sendChain
      .then(async () => {
        if (!closed) {
          await fn();
        }
      })
      .catch((err) => {
        logger.error({ err, matchId }, "WebSocket serialized send error");
      })
      .finally(() => {
        pendingQueueCount = Math.max(0, pendingQueueCount - 1);
      });
  };

  ws.on("pong", () => {
    isAlive = true;
  });

  ws.on("close", cleanup);
  ws.on("error", cleanup);

  // Step 1: Subscribe to match Pub/Sub channel and buffer incoming events
  unsubscribe = await matchPubSub.subscribe(matchId, (event) => {
    if (closed) return;
    if (phase === "buffering") {
      if (handoffBuffer.length >= opts.maxQueueSize) {
        closeAsSlowConsumer();
        return;
      }
      handoffBuffer.push(event);
      return;
    }
    enqueueSerialized(() => processEvent(event));
  });

  if (closed || ws.readyState !== WebSocket.OPEN) {
    cleanup();
    return;
  }

  // Step 2 & 3 & 4: Replay stored balls, drain buffer, switch to live (all serialized)
  enqueueSerialized(async () => {
    await fetchAndSendRange(since);

    while (handoffBuffer.length > 0 && !closed) {
      const bufferedEvent = handoffBuffer.shift();
      if (bufferedEvent) {
        await processEvent(bufferedEvent);
      }
    }

    phase = "live";
  });

  // Periodic gap check against Match.lastSeq to catch missing final balls
  gapTimer = setInterval(() => {
    if (closed || phase !== "live") return;
    enqueueSerialized(async () => {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        select: { lastSeq: true },
      });
      if (row && row.lastSeq > lastSent) {
        await fetchAndSendRange(lastSent, row.lastSeq);
      }
    });
  }, opts.gapCheckIntervalMs);

  // Liveness ping/pong
  pingTimer = setInterval(() => {
    if (closed) return;
    if (!isAlive) {
      logger.debug({ matchId }, "Terminating unresponsive WebSocket client");
      ws.terminate();
      cleanup();
      return;
    }
    isAlive = false;
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }, opts.pingIntervalMs);
}
