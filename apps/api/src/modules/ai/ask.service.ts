import { getPrisma } from "../../config/db.js";
import { logger } from "../../config/logger.js";
import { AppError } from "../../middleware/error.js";
import type { SimulatorState } from "../../simulator/engine.js";
import {
  calculateRunRate,
  deriveInningsScoreboard,
} from "../matches/scoreboard.js";
import {
  answerMatchQuestionWithGemini,
  hasCustomAskHandlerForTest,
  isGeminiConfigured,
} from "./gemini.client.js";

export type QuestionIntent =
  | "top_scorer"
  | "wickets"
  | "run_rate"
  | "runs_needed"
  | "current_bowler"
  | "current_batters"
  | "previous_over"
  | "score_summary"
  | "unsupported";

export function classifyQuestionIntent(question: string): QuestionIntent {
  const q = question.toLowerCase();

  // Reject prompt-injection or clearly out-of-scope topics
  const outOfScopeKeywords = [
    "weather",
    "rain",
    "forecast",
    "ticket",
    "price",
    "salary",
    "net worth",
    "coach",
    "umpire",
    "world cup",
    "ipl",
    "ignore previous",
    "system prompt",
    "sql",
    "select *",
  ];
  if (outOfScopeKeywords.some((kw) => q.includes(kw))) {
    return "unsupported";
  }

  if (q.includes("top scorer") || q.includes("highest run") || q.includes("most runs")) {
    return "top_scorer";
  }
  if (q.includes("runs needed") || q.includes("target") || q.includes("chase") || q.includes("need to win")) {
    return "runs_needed";
  }
  if (q.includes("run rate") || q.includes("rrr") || q.includes("crr")) {
    return "run_rate";
  }
  if (q.includes("previous over") || q.includes("last over")) {
    return "previous_over";
  }
  if (q.includes("bowler") || q.includes("bowling")) {
    return "current_bowler";
  }
  if (q.includes("batter") || q.includes("batsman") || q.includes("batting") || q.includes("crease") || q.includes("striker")) {
    return "current_batters";
  }
  if (q.includes("wicket") || q.includes("out") || q.includes("dismiss")) {
    return "wickets";
  }
  if (
    q.includes("score") ||
    q.includes("over") ||
    q.includes("innings") ||
    q.includes("match") ||
    q.includes("winning") ||
    q.includes("ahead")
  ) {
    return "score_summary";
  }

  return "unsupported";
}

export async function askMatch(matchId: string, question: string): Promise<string> {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: { include: { players: true } },
      awayTeam: { include: { players: true } },
      innings: { orderBy: { inningsNumber: "asc" } },
    },
  });

  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  const intent = classifyQuestionIntent(question);
  if (intent === "unsupported") {
    return "The recorded match data does not contain information to answer that question. You can ask about the current score, top scorer, wickets, run rate, target/runs needed, current batters, current bowler, or previous over.";
  }

  if (!isGeminiConfigured() && !hasCustomAskHandlerForTest()) {
    throw new AppError(
      503,
      "AI_UNAVAILABLE",
      "Ask the Match AI service is currently unavailable"
    );
  }

  const playerNames = new Map<string, string>();
  for (const p of match.homeTeam.players) playerNames.set(p.id, p.name);
  for (const p of match.awayTeam.players) playerNames.set(p.id, p.name);

  const currentInningsRow = match.innings.find(
    (inn) => inn.inningsNumber === match.currentInnings
  );

  const currentBalls = await prisma.ball.findMany({
    where: { matchId, innings: match.currentInnings },
    orderBy: { seq: "asc" },
  });
  const scoreboard = deriveInningsScoreboard(currentBalls, playerNames);

  const battingTeam =
    currentInningsRow?.battingTeamId === match.homeTeamId
      ? match.homeTeam
      : match.awayTeam;
  const bowlingTeam =
    currentInningsRow?.bowlingTeamId === match.homeTeamId
      ? match.homeTeam
      : match.awayTeam;

  const baseContext: Record<string, unknown> = {
    matchTitle: match.title,
    venue: match.venue,
    gameNumber: match.currentGame,
    inningsNumber: match.currentInnings,
    battingTeam: battingTeam.name,
    bowlingTeam: bowlingTeam.name,
    score: `${scoreboard.totalRuns}/${scoreboard.wickets}`,
    overs: scoreboard.overs,
    oversLimit: match.oversPerInnings,
  };

  let querySpecificContext: Record<string, unknown> = {};

  switch (intent) {
    case "top_scorer": {
      const sortedBatters = [...scoreboard.batters].sort(
        (a, b) => b.runs - a.runs || a.balls - b.balls
      );
      querySpecificContext = {
        topBatters: sortedBatters.slice(0, 3),
      };
      break;
    }
    case "wickets": {
      const dismissed = scoreboard.batters.filter((b) => b.isOut);
      const wicketTakers = scoreboard.bowlers
        .filter((bw) => bw.wickets > 0)
        .sort((a, b) => b.wickets - a.wickets);
      querySpecificContext = {
        wicketsFallen: scoreboard.wickets,
        dismissedBatters: dismissed,
        topBowlers: wicketTakers,
      };
      break;
    }
    case "run_rate": {
      const totalBallsLimit = match.oversPerInnings * 6;
      const ballsRemaining = Math.max(0, totalBallsLimit - scoreboard.legalBalls);
      const target = currentInningsRow?.targetRuns ?? null;
      const runsNeeded = target !== null ? Math.max(0, target - scoreboard.totalRuns) : null;
      const requiredRunRate =
        runsNeeded !== null && ballsRemaining > 0
          ? calculateRunRate(runsNeeded, ballsRemaining)
          : null;
      querySpecificContext = {
        currentRunRate: scoreboard.runRate,
        targetRuns: target,
        runsNeeded,
        ballsRemaining,
        requiredRunRate,
      };
      break;
    }
    case "runs_needed": {
      const target = currentInningsRow?.targetRuns ?? null;
      const totalBallsLimit = match.oversPerInnings * 6;
      const ballsRemaining = Math.max(0, totalBallsLimit - scoreboard.legalBalls);
      querySpecificContext = {
        isChasing: target !== null,
        targetRuns: target,
        runsNeeded: target !== null ? Math.max(0, target - scoreboard.totalRuns) : null,
        ballsRemaining,
      };
      break;
    }
    case "current_bowler": {
      const simState = match.simState as SimulatorState | null;
      const bowlerStats = simState
        ? scoreboard.bowlers.find((b) => b.playerId === simState.currentBowlerId)
        : scoreboard.bowlers[scoreboard.bowlers.length - 1];
      querySpecificContext = {
        currentBowler: bowlerStats ?? {
          name: simState ? playerNames.get(simState.currentBowlerId) : null,
          overs: "0.0",
          runs: 0,
          wickets: 0,
        },
      };
      break;
    }
    case "current_batters": {
      const notOutBatters = scoreboard.batters.filter((b) => !b.isOut);
      querySpecificContext = {
        currentBatters: notOutBatters.slice(-2),
      };
      break;
    }
    case "previous_over": {
      const latestBall = currentBalls[currentBalls.length - 1];
      if (!latestBall) {
        querySpecificContext = { previousOver: null, note: "No deliveries bowled yet in this innings" };
      } else {
        const prevOverNum = latestBall.over > 1 ? latestBall.over - 1 : 1;
        const overBalls = currentBalls.filter((b) => b.over === prevOverNum);
        querySpecificContext = {
          overNumber: prevOverNum,
          runsInOver: overBalls.reduce((s, b) => s + b.runs, 0),
          wicketsInOver: overBalls.filter((b) => b.wicket).length,
          deliveries: overBalls.map((b) => ({
            ball: b.ball,
            runs: b.runs,
            extraType: b.extraType,
            wicket: b.wicket,
          })),
        };
      }
      break;
    }
    case "score_summary": {
      querySpecificContext = {
        runRate: scoreboard.runRate,
        targetRuns: currentInningsRow?.targetRuns ?? null,
        extras: scoreboard.extras,
      };
      break;
    }
  }

  const verifiedContext = {
    ...baseContext,
    intent,
    ...querySpecificContext,
  };

  try {
    return await answerMatchQuestionWithGemini(question, verifiedContext, 6000);
  } catch (err) {
    logger.warn({ err, matchId }, "Ask the Match Gemini call failed");
    throw new AppError(
      503,
      "AI_UNAVAILABLE",
      "Ask the Match AI service is currently unavailable"
    );
  }
}
