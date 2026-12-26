import type { LeaderboardEntry, PredictionBucket } from "@krikbuzz/shared";

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket
): { points: number; isExact: boolean } {
  if (predicted === actual) {
    return { points: 10, isExact: true };
  }
  // 6-10 is adjacent to both 0-5 and 11+; 0-5 and 11+ are not adjacent
  if (predicted === "6-10" || actual === "6-10") {
    return { points: 3, isExact: false };
  }
  return { points: 0, isExact: false };
}

export interface RawLeaderboardRow {
  userId: string;
  name: string;
  points: number;
  exactPredictions: number;
  totalPredictions: number;
}

export function rankLeaderboardEntries(
  rows: ReadonlyArray<RawLeaderboardRow>
): LeaderboardEntry[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.exactPredictions !== a.exactPredictions) {
      return b.exactPredictions - a.exactPredictions;
    }
    return a.name.localeCompare(b.name);
  });

  const ranked: LeaderboardEntry[] = [];
  let currentRank = 1;

  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i]!;
    if (i > 0) {
      const prev = sorted[i - 1]!;
      if (
        row.points !== prev.points ||
        row.exactPredictions !== prev.exactPredictions
      ) {
        currentRank = i + 1;
      }
    }
    ranked.push({
      rank: currentRank,
      userId: row.userId,
      name: row.name,
      points: row.points,
      exactPredictions: row.exactPredictions,
      totalPredictions: row.totalPredictions,
    });
  }

  return ranked;
}
