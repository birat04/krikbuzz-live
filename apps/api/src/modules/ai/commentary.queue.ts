import { Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import type { BallEvent, CommentaryEvent } from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { getEnv } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { registerBallCommittedHook } from "../../simulator/runner.js";
import { matchPubSub } from "../../websocket/pubsub.js";
import { buildTemplateCommentary } from "./commentary.template.js";
import {
  generateCommentaryWithGemini,
  hasCustomCommentaryHandlerForTest,
  isGeminiConfigured,
} from "./gemini.client.js";

export interface CommentaryJobData {
  event: BallEvent;
  enqueuedAt: number;
}

const STALE_JOB_AGE_MS = 15_000;
const STALE_SEQ_LAG = 5;

let queueConnection: Redis | null = null;
let workerConnection: Redis | null = null;
let commentaryQueue: Queue<CommentaryJobData> | null = null;
let commentaryWorker: Worker<CommentaryJobData> | null = null;

function createBullConnection(): Redis {
  const env = getEnv();
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
  });
}

function getCommentaryQueue(): Queue<CommentaryJobData> {
  if (!commentaryQueue) {
    queueConnection = createBullConnection();
    commentaryQueue = new Queue<CommentaryJobData>("commentary", {
      connection: queueConnection,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "fixed", delay: 500 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    });
  }
  return commentaryQueue;
}

export async function processCommentaryJob(
  data: CommentaryJobData
): Promise<{ text: string; source: "gemini" | "template" }> {
  const { event, enqueuedAt } = data;
  const prisma = getPrisma();
  const env = getEnv();

  const existing = await prisma.commentary.findUnique({
    where: {
      matchId_ballSeq: {
        matchId: event.matchId,
        ballSeq: event.seq,
      },
    },
  });
  if (existing) {
    return {
      text: existing.text,
      source: existing.source as "gemini" | "template",
    };
  }

  const [ballRow, matchRow] = await Promise.all([
    prisma.ball.findUnique({
      where: {
        matchId_seq: {
          matchId: event.matchId,
          seq: event.seq,
        },
      },
      select: { id: true },
    }),
    prisma.match.findUnique({
      where: { id: event.matchId },
      select: { lastSeq: true },
    }),
  ]);

  if (!ballRow) {
    throw new Error(`Ball not found for ${event.matchId} seq=${event.seq}`);
  }

  const isStale =
    Date.now() - enqueuedAt > STALE_JOB_AGE_MS ||
    (matchRow ? matchRow.lastSeq - event.seq > STALE_SEQ_LAG : false);

  const canUseAi =
    env.AI_COMMENTARY_ENABLED &&
    !isStale &&
    (isGeminiConfigured() || hasCustomCommentaryHandlerForTest());

  let text: string;
  let source: "gemini" | "template";

  if (canUseAi) {
    try {
      text = await generateCommentaryWithGemini(event, 4000);
      source = "gemini";
    } catch (err) {
      logger.warn(
        { err, matchId: event.matchId, seq: event.seq },
        "Gemini commentary failed or timed out; falling back to template"
      );
      text = buildTemplateCommentary(event);
      source = "template";
    }
  } else {
    text = buildTemplateCommentary(event);
    source = "template";
  }

  const created = await prisma.commentary
    .create({
      data: {
        matchId: event.matchId,
        ballId: ballRow.id,
        ballSeq: event.seq,
        text,
        source,
      },
    })
    .catch(async () => {
      // Handle rare concurrent duplicate gracefully
      return prisma.commentary.findUniqueOrThrow({
        where: {
          matchId_ballSeq: {
            matchId: event.matchId,
            ballSeq: event.seq,
          },
        },
      });
    });

  const commentaryEvent: CommentaryEvent = {
    type: "commentary",
    matchId: event.matchId,
    ballSeq: event.seq,
    text: created.text,
    source: created.source as "gemini" | "template",
    createdAt: created.createdAt.toISOString(),
  };

  await matchPubSub.publish(event.matchId, commentaryEvent);

  return {
    text: created.text,
    source: created.source as "gemini" | "template",
  };
}

export async function enqueueCommentary(event: BallEvent): Promise<void> {
  try {
    const queue = getCommentaryQueue();
    await queue.add(`ball-${event.matchId}-${event.seq}`, {
      event,
      enqueuedAt: Date.now(),
    });
  } catch (err) {
    logger.warn(
      { err, matchId: event.matchId, seq: event.seq },
      "Failed to enqueue commentary job"
    );
  }
}

export function startCommentaryWorker(): void {
  if (commentaryWorker) return;
  workerConnection = createBullConnection();
  commentaryWorker = new Worker<CommentaryJobData>(
    "commentary",
    async (job: Job<CommentaryJobData>) => {
      await processCommentaryJob(job.data);
    },
    {
      connection: workerConnection,
      concurrency: 2,
      limiter: {
        max: 10,
        duration: 60_000,
      },
    }
  );

  commentaryWorker.on("failed", (job, err) => {
    logger.warn({ jobId: job?.id, err }, "Commentary job failed");
  });
}

export async function stopCommentaryWorkerAndQueue(): Promise<void> {
  if (commentaryWorker) {
    await commentaryWorker.close();
    commentaryWorker = null;
  }
  if (workerConnection) {
    await workerConnection.quit().catch(() => {});
    workerConnection = null;
  }
  if (commentaryQueue) {
    await commentaryQueue.close();
    commentaryQueue = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => {});
    queueConnection = null;
  }
}

let commentaryHookRegistered = false;
export function ensureCommentaryHook(): void {
  if (commentaryHookRegistered) return;
  commentaryHookRegistered = true;
  registerBallCommittedHook((event) => {
    // Fire-and-forget so commentary queue/Gemini never delays ball commits
    void enqueueCommentary(event);
  });
}

export async function getCommentaryHistory(matchId: string, limit = 50) {
  const prisma = getPrisma();
  const rows = await prisma.commentary.findMany({
    where: { matchId },
    orderBy: { ballSeq: "desc" },
    take: limit,
  });

  return rows.reverse().map((r) => ({
    id: r.id,
    matchId: r.matchId,
    ballSeq: r.ballSeq,
    text: r.text,
    source: r.source,
    createdAt: r.createdAt.toISOString(),
  }));
}
