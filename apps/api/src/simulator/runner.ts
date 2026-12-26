import type { Prisma } from "@prisma/client";
import type { BallEvent, PredictionResultEvent } from "@krikbuzz/shared";
import { getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import { AppError } from "../middleware/error.js";
import {
  scoreCompletedOverTx,
  voidUnstartedOversTx,
} from "../modules/predictions/predictions.service.js";
import {
  createInitialSimulatorState,
  stepSimulator,
  type SimConfig,
  type SimulatorState,
} from "./engine.js";
import { RedisDistributedLock } from "./lock.js";

export type BallCommittedHook = (event: BallEvent) => Promise<void> | void;
export type PredictionScoredHook = (
  event: PredictionResultEvent
) => Promise<void> | void;

const committedHooks: BallCommittedHook[] = [];
const predictionScoredHooks: PredictionScoredHook[] = [];

export function registerBallCommittedHook(hook: BallCommittedHook): void {
  committedHooks.push(hook);
}

export function registerPredictionScoredHook(hook: PredictionScoredHook): void {
  predictionScoredHooks.push(hook);
}

interface LockedMatchRow {
  id: string;
  lastSeq: number;
  oversPerInnings: number;
  maxOversPerBowler: number;
  homeTeamId: string;
  awayTeamId: string;
  currentGame: number;
  currentInnings: number;
  simState: unknown;
}

export async function stepMatch(matchId: string): Promise<BallEvent> {
  const prisma = getPrisma();
  const env = getEnv();

  const committed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedMatchRow[]>`
      SELECT
        id,
        "lastSeq",
        "oversPerInnings",
        "maxOversPerBowler",
        "homeTeamId",
        "awayTeamId",
        "currentGame",
        "currentInnings",
        "simState"
      FROM "Match"
      WHERE id = ${matchId}
      FOR UPDATE
    `;

    const match = rows[0];
    if (!match) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    const [homePlayers, awayPlayers, currentInningsRow] = await Promise.all([
      tx.player.findMany({
        where: { teamId: match.homeTeamId },
        orderBy: { battingOrder: "asc" },
      }),
      tx.player.findMany({
        where: { teamId: match.awayTeamId },
        orderBy: { battingOrder: "asc" },
      }),
      tx.innings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId: match.id,
            inningsNumber: match.currentInnings,
          },
        },
      }),
    ]);

    if (!currentInningsRow) {
      throw new AppError(
        500,
        "INNINGS_MISSING",
        `Current innings ${match.currentInnings} missing for match '${matchId}'`
      );
    }

    const config: SimConfig = {
      oversPerInnings: match.oversPerInnings,
      maxOversPerBowler: match.maxOversPerBowler,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homePlayers,
      awayPlayers,
    };

    const matchSeed =
      env.SIM_SEED +
      Array.from(matchId).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 0);

    const currentState: SimulatorState =
      match.simState && typeof match.simState === "object"
        ? (match.simState as SimulatorState)
        : createInitialSimulatorState(matchSeed, config);

    const stepResult = stepSimulator(currentState, config);
    const nextSeq = match.lastSeq + 1;

    await tx.ball.create({
      data: {
        matchId: match.id,
        inningsId: currentInningsRow.id,
        seq: nextSeq,
        innings: stepResult.ball.innings,
        over: stepResult.ball.over,
        ball: stepResult.ball.ball,
        runs: stepResult.ball.runs,
        runsOffBat: stepResult.ball.runsOffBat,
        extras: stepResult.ball.extras,
        extraType: stepResult.ball.extraType,
        isLegal: stepResult.ball.isLegal,
        isFreeHit: stepResult.ball.isFreeHit,
        wicket: stepResult.ball.wicket,
        wicketType: stepResult.ball.wicketType,
        strikerId: stepResult.ball.strikerId,
        nonStrikerId: stepResult.ball.nonStrikerId,
        bowlerId: stepResult.ball.bowlerId,
        dismissedPlayerId: stepResult.ball.dismissedPlayerId,
      },
    });

    if (stepResult.inningsEnded && stepResult.nextInnings) {
      await tx.innings.update({
        where: { id: currentInningsRow.id },
        data: {
          isCompleted: true,
          endReason: stepResult.inningsEnded.endReason,
        },
      });

      await tx.innings.create({
        data: {
          matchId: match.id,
          inningsNumber: stepResult.nextInnings.inningsNumber,
          gameNumber: stepResult.nextInnings.gameNumber,
          battingTeamId: stepResult.nextInnings.battingTeamId,
          bowlingTeamId: stepResult.nextInnings.bowlingTeamId,
          targetRuns: stepResult.nextInnings.targetRuns,
        },
      });
    }

    await tx.match.update({
      where: { id: match.id },
      data: {
        lastSeq: nextSeq,
        currentGame: stepResult.nextState.gameNumber,
        currentInnings: stepResult.nextState.inningsNumber,
        simState: stepResult.nextState as unknown as Prisma.InputJsonValue,
      },
    });

    // Idempotent prediction scoring on over completion or innings end
    let scoredPredictionEvent: PredictionResultEvent | null = null;
    if (stepResult.inningsEnded) {
      scoredPredictionEvent = await scoreCompletedOverTx(
        tx,
        match.id,
        stepResult.ball.innings,
        stepResult.ball.over
      );
      await voidUnstartedOversTx(
        tx,
        match.id,
        stepResult.ball.innings,
        stepResult.ball.over
      );
    } else if (
      stepResult.ball.isLegal &&
      stepResult.nextState.over > stepResult.ball.over
    ) {
      scoredPredictionEvent = await scoreCompletedOverTx(
        tx,
        match.id,
        stepResult.ball.innings,
        stepResult.ball.over
      );
    }

    const playerNameMap = new Map<string, string>();
    for (const p of homePlayers) playerNameMap.set(p.id, p.name);
    for (const p of awayPlayers) playerNameMap.set(p.id, p.name);

    const event: BallEvent = {
      type: "ball",
      seq: nextSeq,
      matchId: match.id,
      innings: stepResult.ball.innings,
      over: stepResult.ball.over,
      ball: stepResult.ball.ball,
      runs: stepResult.ball.runs,
      wicket: stepResult.ball.wicket,
      runsOffBat: stepResult.ball.runsOffBat,
      extras: stepResult.ball.extras,
      extraType: stepResult.ball.extraType,
      isLegal: stepResult.ball.isLegal,
      isFreeHit: stepResult.ball.isFreeHit,
      wicketType: stepResult.ball.wicketType,
      strikerName: playerNameMap.get(stepResult.ball.strikerId),
      bowlerName: playerNameMap.get(stepResult.ball.bowlerId),
    };

    return { event, scoredPredictionEvent };
  });

  // Publish/enqueue hooks ONLY after transaction commit
  for (const hook of committedHooks) {
    try {
      await hook(committed.event);
    } catch (err) {
      logger.error({ err, seq: committed.event.seq }, "Post-commit ball hook failed");
    }
  }

  if (committed.scoredPredictionEvent) {
    for (const hook of predictionScoredHooks) {
      try {
        await hook(committed.scoredPredictionEvent);
      } catch (err) {
        logger.error({ err }, "Post-commit prediction hook failed");
      }
    }
  }

  return committed.event;
}

interface ActiveLoop {
  timer: NodeJS.Timeout;
  lockKey: string;
  lock: RedisDistributedLock;
  inFlight: boolean;
}

class SimulatorManager {
  private readonly activeLoops = new Map<string, ActiveLoop>();

  isRunning(matchId: string): boolean {
    return this.activeLoops.has(matchId);
  }

  async start(matchId: string): Promise<{ started: boolean; alreadyRunning: boolean }> {
    const prisma = getPrisma();
    const env = getEnv();

    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    await prisma.match.update({
      where: { id: matchId },
      data: { isSimulating: true },
    });

    if (this.activeLoops.has(matchId)) {
      return { started: false, alreadyRunning: true };
    }

    const lockKey = `sim:lock:${matchId}`;
    const lockTtlMs = Math.max(10_000, env.SIM_INTERVAL_MS * 4);
    const lock = new RedisDistributedLock();

    const acquired = await lock.acquire(lockKey, lockTtlMs);
    if (!acquired) {
      logger.info({ matchId }, "Another instance holds the simulator lock");
      return { started: false, alreadyRunning: true };
    }

    const loop: ActiveLoop = {
      lockKey,
      lock,
      inFlight: false,
      timer: setInterval(() => {
        void this.tick(matchId, lockTtlMs);
      }, env.SIM_INTERVAL_MS),
    };

    this.activeLoops.set(matchId, loop);
    logger.info({ matchId, intervalMs: env.SIM_INTERVAL_MS }, "Simulator started");
    return { started: true, alreadyRunning: false };
  }

  private async tick(matchId: string, lockTtlMs: number): Promise<void> {
    const loop = this.activeLoops.get(matchId);
    if (!loop || loop.inFlight) return;

    loop.inFlight = true;
    try {
      const renewed = await loop.lock.renew(loop.lockKey, lockTtlMs);
      if (!renewed) {
        logger.warn({ matchId }, "Lost simulator lock; stopping local loop");
        clearInterval(loop.timer);
        this.activeLoops.delete(matchId);
        return;
      }
      await stepMatch(matchId);
    } catch (err) {
      logger.error({ err, matchId }, "Error in simulator tick");
    } finally {
      loop.inFlight = false;
    }
  }

  async stop(matchId: string): Promise<void> {
    const prisma = getPrisma();
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
    }

    await prisma.match.update({
      where: { id: matchId },
      data: { isSimulating: false },
    });

    const loop = this.activeLoops.get(matchId);
    if (loop) {
      clearInterval(loop.timer);
      this.activeLoops.delete(matchId);
      await loop.lock.release(loop.lockKey).catch((err) => {
        logger.warn({ err, matchId }, "Failed to release simulator lock");
      });
      logger.info({ matchId }, "Simulator stopped");
    }
  }

  async step(matchId: string): Promise<BallEvent> {
    return stepMatch(matchId);
  }

  async stopAllLocal(): Promise<void> {
    const entries = Array.from(this.activeLoops.entries());
    for (const [matchId, loop] of entries) {
      clearInterval(loop.timer);
      this.activeLoops.delete(matchId);
      await loop.lock.release(loop.lockKey).catch(() => {});
    }
  }
}

export const simulatorManager = new SimulatorManager();
