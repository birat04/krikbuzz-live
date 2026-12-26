import type { BallRecord } from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { AppError } from "../../middleware/error.js";
import type { SimulatorState } from "../../simulator/engine.js";
import {
  deriveInningsScoreboard,
  deriveMatchHighlights,
} from "./scoreboard.js";

export async function listMatches() {
  const prisma = getPrisma();
  const matches = await prisma.match.findMany({
    include: {
      homeTeam: true,
      awayTeam: true,
      innings: {
        orderBy: { inningsNumber: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const summaries = await Promise.all(
    matches.map(async (m) => {
      const currentInningsRow = m.innings.find(
        (inn) => inn.inningsNumber === m.currentInnings
      );
      const balls = currentInningsRow
        ? await prisma.ball.findMany({
            where: { matchId: m.id, innings: m.currentInnings },
            orderBy: { seq: "asc" },
          })
        : [];
      const scoreboard = deriveInningsScoreboard(balls, new Map());

      return {
        id: m.id,
        title: m.title,
        venue: m.venue,
        format: m.format,
        oversPerInnings: m.oversPerInnings,
        status: m.status,
        currentGame: m.currentGame,
        currentInnings: m.currentInnings,
        lastSeq: m.lastSeq,
        isSimulating: m.isSimulating,
        homeTeam: {
          id: m.homeTeam.id,
          name: m.homeTeam.name,
          shortName: m.homeTeam.shortName,
          primaryColor: m.homeTeam.primaryColor,
        },
        awayTeam: {
          id: m.awayTeam.id,
          name: m.awayTeam.name,
          shortName: m.awayTeam.shortName,
          primaryColor: m.awayTeam.primaryColor,
        },
        scoreboard: {
          battingTeamId: currentInningsRow?.battingTeamId ?? m.homeTeamId,
          bowlingTeamId: currentInningsRow?.bowlingTeamId ?? m.awayTeamId,
          targetRuns: currentInningsRow?.targetRuns ?? null,
          totalRuns: scoreboard.totalRuns,
          wickets: scoreboard.wickets,
          overs: scoreboard.overs,
          legalBalls: scoreboard.legalBalls,
          runRate: scoreboard.runRate,
        },
      };
    })
  );

  return summaries;
}

export async function getMatchDetail(matchId: string) {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: {
        include: { players: { orderBy: { battingOrder: "asc" } } },
      },
      awayTeam: {
        include: { players: { orderBy: { battingOrder: "asc" } } },
      },
      innings: {
        orderBy: { inningsNumber: "asc" },
      },
    },
  });

  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  const playerNames = new Map<string, string>();
  for (const p of match.homeTeam.players) playerNames.set(p.id, p.name);
  for (const p of match.awayTeam.players) playerNames.set(p.id, p.name);

  const currentInningsRow = match.innings.find(
    (inn) => inn.inningsNumber === match.currentInnings
  );

  const currentInningsBalls = await prisma.ball.findMany({
    where: { matchId: match.id, innings: match.currentInnings },
    orderBy: { seq: "asc" },
  });

  const scoreboard = deriveInningsScoreboard(currentInningsBalls, playerNames);
  const highlights = deriveMatchHighlights(currentInningsBalls, playerNames);

  const simState = match.simState as SimulatorState | null;
  let currentStriker: { id: string; name: string } | null = null;
  let currentNonStriker: { id: string; name: string } | null = null;
  let currentBowler: { id: string; name: string } | null = null;

  if (simState) {
    const battingPlayers =
      simState.battingTeamId === match.homeTeamId
        ? match.homeTeam.players
        : match.awayTeam.players;
    const s = battingPlayers[simState.strikerIndex];
    const ns = battingPlayers[simState.nonStrikerIndex];
    if (s) currentStriker = { id: s.id, name: s.name };
    if (ns) currentNonStriker = { id: ns.id, name: ns.name };
    currentBowler = {
      id: simState.currentBowlerId,
      name: playerNames.get(simState.currentBowlerId) ?? "Unknown",
    };
  }

  return {
    id: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    oversPerInnings: match.oversPerInnings,
    maxOversPerBowler: match.maxOversPerBowler,
    status: match.status,
    currentGame: match.currentGame,
    currentInnings: match.currentInnings,
    lastSeq: match.lastSeq,
    isSimulating: match.isSimulating,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    currentInningsMeta: currentInningsRow ?? null,
    currentPlayers: {
      striker: currentStriker,
      nonStriker: currentNonStriker,
      bowler: currentBowler,
      isFreeHit: simState?.isFreeHit ?? false,
    },
    scoreboard,
    highlights,
  };
}

export async function getMatchHighlights(matchId: string) {
  const detail = await getMatchDetail(matchId);
  return detail.highlights;
}

export async function getBallsSince(
  matchId: string,
  since: number
): Promise<BallRecord[]> {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  const balls = await prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: since },
    },
    orderBy: { seq: "asc" },
  });

  return balls.map((b) => ({
    id: b.id,
    matchId: b.matchId,
    seq: b.seq,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    runs: b.runs,
    runsOffBat: b.runsOffBat,
    extras: b.extras,
    extraType: b.extraType,
    isLegal: b.isLegal,
    isFreeHit: b.isFreeHit,
    wicket: b.wicket,
    wicketType: b.wicketType,
    strikerId: b.strikerId,
    nonStrikerId: b.nonStrikerId,
    bowlerId: b.bowlerId,
    dismissedPlayerId: b.dismissedPlayerId,
    createdAt: b.createdAt.toISOString(),
  }));
}
