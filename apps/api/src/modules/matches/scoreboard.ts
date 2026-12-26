export interface StoredBallForScoreboard {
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
  nonStrikerId: string | null;
  bowlerId: string | null;
  dismissedPlayerId: string | null;
}

export interface BatterScorecard {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface BowlerScorecard {
  playerId: string;
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  wides: number;
  noballs: number;
  economy: number;
}

export interface DerivedInningsScoreboard {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noballs: number;
  };
  batters: BatterScorecard[];
  bowlers: BowlerScorecard[];
  recentBalls: StoredBallForScoreboard[];
}

export interface MatchHighlight {
  id: string;
  kind: "wicket" | "six" | "four" | "big_over";
  seq: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  title: string;
  detail: string;
}

export function deriveMatchHighlights(
  balls: ReadonlyArray<StoredBallForScoreboard>,
  playerNames: ReadonlyMap<string, string>
): MatchHighlight[] {
  const highlights: MatchHighlight[] = [];
  const overRuns = new Map<string, { runs: number; lastSeq: number; innings: number; over: number }>();

  for (const b of balls) {
    const striker = (b.strikerId && playerNames.get(b.strikerId)) || "Batter";
    const bowler = (b.bowlerId && playerNames.get(b.bowlerId)) || "Bowler";
    const overLabel = `${b.over - 1}.${b.ball}`;

    const overKey = `${b.innings}:${b.over}`;
    const prevOver = overRuns.get(overKey) ?? {
      runs: 0,
      lastSeq: b.seq,
      innings: b.innings,
      over: b.over,
    };
    prevOver.runs += b.runs;
    prevOver.lastSeq = b.seq;
    overRuns.set(overKey, prevOver);

    if (b.wicket) {
      const dismissal = b.wicketType ? b.wicketType.replace("_", " ") : "out";
      highlights.push({
        id: `hl-w-${b.seq}`,
        kind: "wicket",
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        runs: b.runs,
        title: `WICKET! ${striker} (${dismissal})`,
        detail: `${bowler} strikes in Over ${overLabel} (Inn ${b.innings})`,
      });
    } else if (b.runsOffBat === 6) {
      highlights.push({
        id: `hl-6-${b.seq}`,
        kind: "six",
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        runs: b.runs,
        title: `SIX! ${striker} clears the ropes`,
        detail: `6 runs off ${bowler} in Over ${overLabel} (Inn ${b.innings})`,
      });
    } else if (b.runsOffBat === 4) {
      highlights.push({
        id: `hl-4-${b.seq}`,
        kind: "four",
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        runs: b.runs,
        title: `FOUR! ${striker} finds the boundary`,
        detail: `4 runs off ${bowler} in Over ${overLabel} (Inn ${b.innings})`,
      });
    }
  }

  for (const ov of overRuns.values()) {
    if (ov.runs >= 12) {
      highlights.push({
        id: `hl-ov-${ov.innings}-${ov.over}`,
        kind: "big_over",
        seq: ov.lastSeq,
        innings: ov.innings,
        over: ov.over,
        ball: 6,
        runs: ov.runs,
        title: `BIG OVER! ${ov.runs} runs in Over ${ov.over}`,
        detail: `Innings ${ov.innings} · Over ${ov.over} yielded ${ov.runs} runs`,
      });
    }
  }

  return highlights.sort((a, b) => b.seq - a.seq).slice(0, 25);
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function deriveInningsScoreboard(
  balls: ReadonlyArray<StoredBallForScoreboard>,
  playerNames: ReadonlyMap<string, string>
): DerivedInningsScoreboard {
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extrasTotal = 0;
  let wides = 0;
  let noballs = 0;

  const batterMap = new Map<string, BatterScorecard>();
  const bowlerMap = new Map<string, BowlerScorecard>();

  const ensureBatter = (playerId: string): BatterScorecard => {
    let entry = batterMap.get(playerId);
    if (!entry) {
      entry = {
        playerId,
        name: playerNames.get(playerId) ?? "Unknown",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        wicketType: null,
      };
      batterMap.set(playerId, entry);
    }
    return entry;
  };

  const ensureBowler = (playerId: string): BowlerScorecard => {
    let entry = bowlerMap.get(playerId);
    if (!entry) {
      entry = {
        playerId,
        name: playerNames.get(playerId) ?? "Unknown",
        legalBalls: 0,
        overs: "0.0",
        runs: 0,
        wickets: 0,
        wides: 0,
        noballs: 0,
        economy: 0,
      };
      bowlerMap.set(playerId, entry);
    }
    return entry;
  };

  for (const b of balls) {
    totalRuns += b.runs;
    if (b.wicket) wickets += 1;
    if (b.isLegal) legalBalls += 1;
    extrasTotal += b.extras;
    if (b.extraType === "wide") wides += b.extras;
    if (b.extraType === "noball") noballs += b.extras;

    if (b.strikerId) {
      const batter = ensureBatter(b.strikerId);
      batter.runs += b.runsOffBat;
      if (b.extraType !== "wide") {
        batter.balls += 1;
      }
      if (b.runsOffBat === 4) batter.fours += 1;
      if (b.runsOffBat === 6) batter.sixes += 1;
    }

    if (b.nonStrikerId) {
      ensureBatter(b.nonStrikerId);
    }

    if (b.wicket && b.dismissedPlayerId) {
      const dismissed = ensureBatter(b.dismissedPlayerId);
      dismissed.isOut = true;
      dismissed.wicketType = b.wicketType;
    }

    if (b.bowlerId) {
      const bowler = ensureBowler(b.bowlerId);
      if (b.isLegal) bowler.legalBalls += 1;
      bowler.runs += b.runs;
      if (b.wicket && b.wicketType !== "run_out") {
        bowler.wickets += 1;
      }
      if (b.extraType === "wide") bowler.wides += 1;
      if (b.extraType === "noball") bowler.noballs += 1;
    }
  }

  for (const bowler of bowlerMap.values()) {
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calculateRunRate(bowler.runs, bowler.legalBalls);
  }

  return {
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras: {
      total: extrasTotal,
      wides,
      noballs,
    },
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    recentBalls: balls.slice(-12),
  };
}
