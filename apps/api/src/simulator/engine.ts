export interface SimPlayer {
  id: string;
  name: string;
  role: string;
  battingOrder: number;
}

export interface SimConfig {
  oversPerInnings: number;
  maxOversPerBowler: number;
  homeTeamId: string;
  awayTeamId: string;
  homePlayers: SimPlayer[];
  awayPlayers: SimPlayer[];
}

export interface SimulatorState {
  rngState: number;
  gameNumber: number;
  inningsNumber: number;
  battingTeamId: string;
  bowlingTeamId: string;
  over: number;
  legalBallsInOver: number;
  totalRuns: number;
  wickets: number;
  legalBallsInInnings: number;
  targetRuns: number | null;
  strikerIndex: number;
  nonStrikerIndex: number;
  nextBatterIndex: number;
  currentBowlerId: string;
  previousOverBowlerId: string | null;
  bowlerLegalBalls: Record<string, number>;
  isFreeHit: boolean;
}

export type InningsEndReason = "overs_complete" | "all_out" | "target_chased";

export interface GeneratedBall {
  innings: number;
  over: number;
  ball: number;
  runs: number;
  runsOffBat: number;
  extras: number;
  extraType: "wide" | "noball" | null;
  isLegal: boolean;
  isFreeHit: boolean;
  wicket: boolean;
  wicketType: string | null;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  dismissedPlayerId: string | null;
}

export interface StepResult {
  ball: GeneratedBall;
  inningsEnded: {
    inningsNumber: number;
    gameNumber: number;
    totalRuns: number;
    wickets: number;
    endReason: InningsEndReason;
  } | null;
  nextInnings: {
    inningsNumber: number;
    gameNumber: number;
    battingTeamId: string;
    bowlingTeamId: string;
    targetRuns: number | null;
  } | null;
  nextState: SimulatorState;
}

/** Mulberry32 deterministic PRNG: returns [nextRngState, float in [0, 1)] */
function nextRandom(rngState: number): [number, number] {
  let t = (rngState + 0x6d2b79f5) | 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [nextState, value];
}

function getTeamPlayers(config: SimConfig, teamId: string): SimPlayer[] {
  const players = teamId === config.homeTeamId ? config.homePlayers : config.awayPlayers;
  return [...players].sort((a, b) => a.battingOrder - b.battingOrder);
}

function pickBowler(
  rngState: number,
  bowlingPlayers: SimPlayer[],
  bowlerLegalBalls: Record<string, number>,
  previousOverBowlerId: string | null,
  maxOversPerBowler: number
): [number, string] {
  const maxLegalBalls = maxOversPerBowler * 6;
  const eligibleSpecialists = bowlingPlayers.filter(
    (p) =>
      (p.role === "bowler" || p.role === "allrounder") &&
      p.id !== previousOverBowlerId &&
      (bowlerLegalBalls[p.id] ?? 0) < maxLegalBalls
  );

  const eligibleAny =
    eligibleSpecialists.length > 0
      ? eligibleSpecialists
      : bowlingPlayers.filter(
          (p) =>
            p.id !== previousOverBowlerId &&
            (bowlerLegalBalls[p.id] ?? 0) < maxLegalBalls
        );

  const pool = eligibleAny.length > 0 ? eligibleAny : bowlingPlayers;
  const [nextRng, rand] = nextRandom(rngState);
  const idx = Math.floor(rand * pool.length);
  const chosen = pool[idx] ?? pool[0];
  if (!chosen) {
    throw new Error("No players available to bowl");
  }
  return [nextRng, chosen.id];
}

export function createInitialSimulatorState(
  seed: number,
  config: SimConfig
): SimulatorState {
  const initialRng = (seed | 0) === 0 ? 1 : seed | 0;
  const bowlingPlayers = getTeamPlayers(config, config.awayTeamId);
  const [rngState, bowlerId] = pickBowler(
    initialRng,
    bowlingPlayers,
    {},
    null,
    config.maxOversPerBowler
  );

  return {
    rngState,
    gameNumber: 1,
    inningsNumber: 1,
    battingTeamId: config.homeTeamId,
    bowlingTeamId: config.awayTeamId,
    over: 1,
    legalBallsInOver: 0,
    totalRuns: 0,
    wickets: 0,
    legalBallsInInnings: 0,
    targetRuns: null,
    strikerIndex: 0,
    nonStrikerIndex: 1,
    nextBatterIndex: 2,
    currentBowlerId: bowlerId,
    previousOverBowlerId: null,
    bowlerLegalBalls: {},
    isFreeHit: false,
  };
}

const LEGAL_RUNS_TABLE: ReadonlyArray<{ runs: number; weight: number }> = [
  { runs: 0, weight: 0.34 },
  { runs: 1, weight: 0.36 },
  { runs: 2, weight: 0.10 },
  { runs: 3, weight: 0.02 },
  { runs: 4, weight: 0.12 },
  { runs: 6, weight: 0.06 },
];

const WICKET_TYPES = ["bowled", "caught", "lbw", "stumped", "run_out"] as const;

function pickWeightedRuns(rand: number): number {
  let cumulative = 0;
  for (const entry of LEGAL_RUNS_TABLE) {
    cumulative += entry.weight;
    if (rand < cumulative) {
      return entry.runs;
    }
  }
  return 0;
}

export function stepSimulator(
  state: SimulatorState,
  config: SimConfig
): StepResult {
  const battingPlayers = getTeamPlayers(config, state.battingTeamId);
  const bowlingPlayers = getTeamPlayers(config, state.bowlingTeamId);

  const striker = battingPlayers[state.strikerIndex];
  const nonStriker = battingPlayers[state.nonStrikerIndex];
  if (!striker || !nonStriker) {
    throw new Error("Invalid striker/non-striker index in simulator state");
  }

  let rng = state.rngState;
  const ballNumber = state.legalBallsInOver + 1;
  const currentIsFreeHit = state.isFreeHit;

  const [rngAfterDelivery, deliveryRoll] = nextRandom(rng);
  rng = rngAfterDelivery;

  let runsOffBat = 0;
  let extras = 0;
  let extraType: "wide" | "noball" | null = null;
  let isLegal = true;
  let wicket = false;
  let wicketType: string | null = null;
  let nextIsFreeHit = currentIsFreeHit;

  if (deliveryRoll < 0.04) {
    // Wide delivery: 1 extra, not legal, free hit carries over
    isLegal = false;
    extraType = "wide";
    extras = 1;
  } else if (deliveryRoll < 0.07) {
    // No-ball delivery: 1 extra + possible runs off bat, not legal, next ball is free hit
    isLegal = false;
    extraType = "noball";
    extras = 1;
    nextIsFreeHit = true;

    let nbRunsRoll: number;
    [rng, nbRunsRoll] = nextRandom(rng);
    if (nbRunsRoll < 0.55) runsOffBat = 0;
    else if (nbRunsRoll < 0.80) runsOffBat = 1;
    else if (nbRunsRoll < 0.92) runsOffBat = 4;
    else runsOffBat = 6;
  } else {
    // Legal delivery: consumes free hit
    nextIsFreeHit = false;

    let wicketRoll: number;
    [rng, wicketRoll] = nextRandom(rng);

    const wicketThreshold = currentIsFreeHit ? 0.01 : 0.05;
    if (wicketRoll < wicketThreshold) {
      wicket = true;
      if (currentIsFreeHit) {
        // On a free hit, only run_out (among our dismissal types) is allowed
        wicketType = "run_out";
      } else {
        let wtRoll: number;
        [rng, wtRoll] = nextRandom(rng);
        const wtIdx = Math.floor(wtRoll * WICKET_TYPES.length);
        wicketType = WICKET_TYPES[wtIdx] ?? "caught";
      }
    } else {
      let runsRoll: number;
      [rng, runsRoll] = nextRandom(rng);
      runsOffBat = pickWeightedRuns(runsRoll);
    }
  }

  const totalBallRuns = runsOffBat + extras;

  const ball: GeneratedBall = {
    innings: state.inningsNumber,
    over: state.over,
    ball: ballNumber,
    runs: totalBallRuns,
    runsOffBat,
    extras,
    extraType,
    isLegal,
    isFreeHit: currentIsFreeHit,
    wicket,
    wicketType,
    strikerId: striker.id,
    nonStrikerId: nonStriker.id,
    bowlerId: state.currentBowlerId,
    dismissedPlayerId: wicket ? striker.id : null,
  };

  // Compute updated innings state
  const newTotalRuns = state.totalRuns + totalBallRuns;
  const newWickets = state.wickets + (wicket ? 1 : 0);
  const newLegalBallsInInnings = state.legalBallsInInnings + (isLegal ? 1 : 0);
  let newLegalBallsInOver = state.legalBallsInOver + (isLegal ? 1 : 0);
  let newOver = state.over;

  const newBowlerLegalBalls = { ...state.bowlerLegalBalls };
  if (isLegal) {
    newBowlerLegalBalls[state.currentBowlerId] =
      (newBowlerLegalBalls[state.currentBowlerId] ?? 0) + 1;
  }

  let newStrikerIndex = state.strikerIndex;
  let newNonStrikerIndex = state.nonStrikerIndex;
  let newNextBatterIndex = state.nextBatterIndex;

  if (wicket) {
    if (newWickets < 10 && newNextBatterIndex < battingPlayers.length) {
      newStrikerIndex = newNextBatterIndex;
      newNextBatterIndex += 1;
    }
  } else if (runsOffBat % 2 === 1) {
    const tmp = newStrikerIndex;
    newStrikerIndex = newNonStrikerIndex;
    newNonStrikerIndex = tmp;
  }

  // Check innings end conditions
  let endReason: InningsEndReason | null = null;
  if (newWickets >= 10) {
    endReason = "all_out";
  } else if (state.targetRuns !== null && newTotalRuns >= state.targetRuns) {
    endReason = "target_chased";
  } else if (newLegalBallsInInnings >= config.oversPerInnings * 6) {
    endReason = "overs_complete";
  }

  if (endReason !== null) {
    const isSecondInningsOfGame = state.inningsNumber % 2 === 0;
    const nextInningsNumber = state.inningsNumber + 1;
    const nextGameNumber = isSecondInningsOfGame
      ? state.gameNumber + 1
      : state.gameNumber;

    // Innings 2 chases Innings 1; new game resets target and alternates opening team
    const nextBattingTeamId = state.bowlingTeamId;
    const nextBowlingTeamId = state.battingTeamId;
    const nextTargetRuns = isSecondInningsOfGame ? null : newTotalRuns + 1;

    const nextBowlingPlayers = getTeamPlayers(config, nextBowlingTeamId);
    let nextBowlerId: string;
    [rng, nextBowlerId] = pickBowler(
      rng,
      nextBowlingPlayers,
      {},
      null,
      config.maxOversPerBowler
    );

    const nextState: SimulatorState = {
      rngState: rng,
      gameNumber: nextGameNumber,
      inningsNumber: nextInningsNumber,
      battingTeamId: nextBattingTeamId,
      bowlingTeamId: nextBowlingTeamId,
      over: 1,
      legalBallsInOver: 0,
      totalRuns: 0,
      wickets: 0,
      legalBallsInInnings: 0,
      targetRuns: nextTargetRuns,
      strikerIndex: 0,
      nonStrikerIndex: 1,
      nextBatterIndex: 2,
      currentBowlerId: nextBowlerId,
      previousOverBowlerId: null,
      bowlerLegalBalls: {},
      isFreeHit: false,
    };

    return {
      ball,
      inningsEnded: {
        inningsNumber: state.inningsNumber,
        gameNumber: state.gameNumber,
        totalRuns: newTotalRuns,
        wickets: newWickets,
        endReason,
      },
      nextInnings: {
        inningsNumber: nextInningsNumber,
        gameNumber: nextGameNumber,
        battingTeamId: nextBattingTeamId,
        bowlingTeamId: nextBowlingTeamId,
        targetRuns: nextTargetRuns,
      },
      nextState,
    };
  }

  // Handle over completion if innings continues
  let newCurrentBowlerId = state.currentBowlerId;
  let newPreviousOverBowlerId = state.previousOverBowlerId;

  if (newLegalBallsInOver >= 6) {
    newOver += 1;
    newLegalBallsInOver = 0;

    // End-of-over strike rotation
    const tmp = newStrikerIndex;
    newStrikerIndex = newNonStrikerIndex;
    newNonStrikerIndex = tmp;

    newPreviousOverBowlerId = state.currentBowlerId;
    [rng, newCurrentBowlerId] = pickBowler(
      rng,
      bowlingPlayers,
      newBowlerLegalBalls,
      newPreviousOverBowlerId,
      config.maxOversPerBowler
    );
  }

  return {
    ball,
    inningsEnded: null,
    nextInnings: null,
    nextState: {
      rngState: rng,
      gameNumber: state.gameNumber,
      inningsNumber: state.inningsNumber,
      battingTeamId: state.battingTeamId,
      bowlingTeamId: state.bowlingTeamId,
      over: newOver,
      legalBallsInOver: newLegalBallsInOver,
      totalRuns: newTotalRuns,
      wickets: newWickets,
      legalBallsInInnings: newLegalBallsInInnings,
      targetRuns: state.targetRuns,
      strikerIndex: newStrikerIndex,
      nonStrikerIndex: newNonStrikerIndex,
      nextBatterIndex: newNextBatterIndex,
      currentBowlerId: newCurrentBowlerId,
      previousOverBowlerId: newPreviousOverBowlerId,
      bowlerLegalBalls: newBowlerLegalBalls,
      isFreeHit: nextIsFreeHit,
    },
  };
}
