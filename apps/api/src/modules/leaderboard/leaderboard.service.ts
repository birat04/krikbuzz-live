import type { LeaderboardEntry } from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { AppError } from "../../middleware/error.js";
import { rankLeaderboardEntries } from "../predictions/scoring.js";

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  const results = await prisma.predictionResult.findMany({
    where: { matchId },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
  });

  const userMap = new Map<
    string,
    {
      userId: string;
      name: string;
      points: number;
      exactPredictions: number;
      totalPredictions: number;
    }
  >();

  for (const r of results) {
    let entry = userMap.get(r.userId);
    if (!entry) {
      entry = {
        userId: r.userId,
        name: r.user.name,
        points: 0,
        exactPredictions: 0,
        totalPredictions: 0,
      };
      userMap.set(r.userId, entry);
    }
    entry.points += r.points;
    if (r.isExact) entry.exactPredictions += 1;
    if (!r.isVoid) entry.totalPredictions += 1;
  }

  return rankLeaderboardEntries(Array.from(userMap.values()));
}
