import { Prisma } from "@prisma/client";
import type {
  CreatePredictionRequest,
  PredictionBucket,
  PredictionResultEvent,
} from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { AppError } from "../../middleware/error.js";
import { bucketForRuns, scorePredictionBucket } from "./scoring.js";

interface LockedMatchForPrediction {
  id: string;
  currentInnings: number;
  oversPerInnings: number;
}

export async function placePrediction(
  userId: string,
  matchId: string,
  input: CreatePredictionRequest
) {
  const prisma = getPrisma();

  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the same Match row as ball insertion to enforce the lock boundary atomically
      const rows = await tx.$queryRaw<LockedMatchForPrediction[]>`
        SELECT id, "currentInnings", "oversPerInnings"
        FROM "Match"
        WHERE id = ${matchId}
        FOR UPDATE
      `;
      const match = rows[0];
      if (!match) {
        throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
      }

      if (input.over < 1 || input.over > match.oversPerInnings) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `Over must be between 1 and ${match.oversPerInnings}`
        );
      }

      if (input.innings < match.currentInnings) {
        throw new AppError(
          409,
          "PREDICTION_LOCKED",
          "Cannot predict an innings that has already finished"
        );
      }

      const inningsRow = await tx.innings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId,
            inningsNumber: input.innings,
          },
        },
        select: { isCompleted: true },
      });

      if (inningsRow?.isCompleted) {
        throw new AppError(
          409,
          "PREDICTION_LOCKED",
          "Predictions for this innings are locked"
        );
      }

      // Open until the first delivery of that over is committed
      const firstBall = await tx.ball.findFirst({
        where: {
          matchId,
          innings: input.innings,
          over: input.over,
        },
        select: { id: true },
      });

      if (firstBall) {
        throw new AppError(
          409,
          "PREDICTION_LOCKED",
          `Predictions for innings ${input.innings} over ${input.over} are locked`
        );
      }

      const prediction = await tx.prediction.create({
        data: {
          userId,
          matchId,
          innings: input.innings,
          over: input.over,
          bucket: input.bucket,
        },
      });

      return prediction;
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new AppError(
        409,
        "PREDICTION_EXISTS",
        "You have already submitted a prediction for this over"
      );
    }
    throw err;
  }
}

export async function getMyPredictions(userId: string, matchId: string) {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  return prisma.prediction.findMany({
    where: { userId, matchId },
    include: { result: true },
    orderBy: [{ innings: "desc" }, { over: "desc" }],
    take: 50,
  });
}

export async function scoreCompletedOverTx(
  tx: Prisma.TransactionClient,
  matchId: string,
  innings: number,
  over: number
): Promise<PredictionResultEvent | null> {
  const predictions = await tx.prediction.findMany({
    where: { matchId, innings, over },
  });

  if (predictions.length === 0) {
    return null;
  }

  const balls = await tx.ball.findMany({
    where: { matchId, innings, over },
    select: { runs: true },
  });

  if (balls.length === 0) {
    return null;
  }

  const actualRuns = balls.reduce((sum, b) => sum + b.runs, 0);
  const actualBucket = bucketForRuns(actualRuns);

  await tx.predictionResult.createMany({
    data: predictions.map((p) => {
      const { points, isExact } = scorePredictionBucket(
        p.bucket as PredictionBucket,
        actualBucket
      );
      return {
        predictionId: p.id,
        userId: p.userId,
        matchId,
        innings,
        over,
        actualRuns,
        actualBucket,
        points,
        isExact,
        isVoid: false,
      };
    }),
    skipDuplicates: true,
  });

  return {
    type: "prediction_result",
    matchId,
    innings,
    over,
    actualRuns,
    actualBucket,
  };
}

export async function voidUnstartedOversTx(
  tx: Prisma.TransactionClient,
  matchId: string,
  innings: number,
  lastPlayedOver: number
): Promise<number> {
  const predictions = await tx.prediction.findMany({
    where: {
      matchId,
      innings,
      over: { gt: lastPlayedOver },
    },
  });

  if (predictions.length === 0) {
    return 0;
  }

  const res = await tx.predictionResult.createMany({
    data: predictions.map((p) => ({
      predictionId: p.id,
      userId: p.userId,
      matchId,
      innings,
      over: p.over,
      actualRuns: null,
      actualBucket: null,
      points: 0,
      isExact: false,
      isVoid: true,
    })),
    skipDuplicates: true,
  });

  return res.count;
}
