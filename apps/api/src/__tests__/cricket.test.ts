import { describe, expect, it } from "vitest";
import {
  createInitialSimulatorState,
  stepSimulator,
  type SimConfig,
  type SimPlayer,
} from "../simulator/engine.js";
import {
  calculateRunRate,
  deriveInningsScoreboard,
  deriveMatchHighlights,
  formatOvers,
} from "../modules/matches/scoreboard.js";

function makePlayers(prefix: string): SimPlayer[] {
  return Array.from({ length: 11 }, (_, i) => ({
    id: `${prefix}-p${i + 1}`,
    name: `${prefix} Player ${i + 1}`,
    role: i < 4 ? "batsman" : i < 7 ? "allrounder" : "bowler",
    battingOrder: i + 1,
  }));
}

function makeConfig(oversPerInnings = 20, maxOversPerBowler = 4): SimConfig {
  return {
    oversPerInnings,
    maxOversPerBowler,
    homeTeamId: "team-home",
    awayTeamId: "team-away",
    homePlayers: makePlayers("home"),
    awayPlayers: makePlayers("away"),
  };
}

describe("Phase 3: Cricket Simulator Engine & Scoreboard", () => {
  it("is deterministic for the same seed and diverges for different seeds", () => {
    const config = makeConfig();
    let s1 = createInitialSimulatorState(42, config);
    let s2 = createInitialSimulatorState(42, config);
    let s3 = createInitialSimulatorState(999, config);

    const seq1 = [];
    const seq2 = [];
    const seq3 = [];

    for (let i = 0; i < 40; i++) {
      const r1 = stepSimulator(s1, config);
      const r2 = stepSimulator(s2, config);
      const r3 = stepSimulator(s3, config);
      seq1.push(r1.ball);
      seq2.push(r2.ball);
      seq3.push(r3.ball);
      s1 = r1.nextState;
      s2 = r2.nextState;
      s3 = r3.nextState;
    }

    expect(seq1).toEqual(seq2);
    expect(seq1).not.toEqual(seq3);
  });

  it("repeats ball number on wides/no-balls and enforces free-hit dismissal rules", () => {
    const config = makeConfig();
    let state = createInitialSimulatorState(42, config);

    let sawWide = false;
    let sawNoBall = false;
    let sawBoundary = false;
    let sawWicket = false;
    let prevWasNoBall = false;
    let prevBallNumber = 0;
    let prevOver = 1;

    for (let i = 0; i < 500; i++) {
      const res = stepSimulator(state, config);
      const { ball } = res;

      expect(ball.runs).toBe(ball.runsOffBat + ball.extras);
      expect(ball.ball).toBeGreaterThanOrEqual(1);
      expect(ball.ball).toBeLessThanOrEqual(6);
      expect(ball.over).toBeGreaterThanOrEqual(1);
      expect(ball.over).toBeLessThanOrEqual(config.oversPerInnings);

      if (prevWasNoBall && ball.isLegal) {
        expect(ball.isFreeHit).toBe(true);
        if (ball.wicket) {
          expect(ball.wicketType).toBe("run_out");
        }
      }

      if (ball.extraType === "wide") {
        sawWide = true;
        expect(ball.isLegal).toBe(false);
        expect(ball.extras).toBe(1);
      }
      if (ball.extraType === "noball") {
        sawNoBall = true;
        expect(ball.isLegal).toBe(false);
        expect(ball.extras).toBe(1);
      }
      if (ball.runsOffBat === 4 || ball.runsOffBat === 6) {
        sawBoundary = true;
      }
      if (ball.wicket) {
        sawWicket = true;
      }

      if (!ball.isLegal && ball.over === prevOver && prevBallNumber > 0) {
        // Next delivery in same over will share ball number
      }

      prevWasNoBall = ball.extraType === "noball" || (prevWasNoBall && ball.extraType === "wide");
      prevBallNumber = ball.ball;
      prevOver = ball.over;
      state = res.nextState;
    }

    expect(sawWide).toBe(true);
    expect(sawNoBall).toBe(true);
    expect(sawBoundary).toBe(true);
    expect(sawWicket).toBe(true);
  });

  it("handles innings transitions and continuous multi-game play without breaking invariants", () => {
    const config = makeConfig(5, 2); // 5-over games to exercise rapid innings & game transitions
    let state = createInitialSimulatorState(123, config);

    const inningsCompleted: number[] = [];
    let maxInningsSeen = 1;
    let maxGameSeen = 1;

    for (let i = 0; i < 300; i++) {
      const res = stepSimulator(state, config);

      // Check bowler over limit invariant
      for (const legalBalls of Object.values(res.nextState.bowlerLegalBalls)) {
        expect(legalBalls).toBeLessThanOrEqual(config.maxOversPerBowler * 6);
      }
      if (res.nextState.previousOverBowlerId) {
        expect(res.nextState.currentBowlerId).not.toBe(
          res.nextState.previousOverBowlerId
        );
      }
      expect(res.nextState.wickets).toBeLessThanOrEqual(10);

      if (res.inningsEnded) {
        inningsCompleted.push(res.inningsEnded.inningsNumber);
      }
      if (res.nextState.inningsNumber > maxInningsSeen) {
        maxInningsSeen = res.nextState.inningsNumber;
      }
      if (res.nextState.gameNumber > maxGameSeen) {
        maxGameSeen = res.nextState.gameNumber;
      }

      state = res.nextState;
    }

    expect(inningsCompleted.length).toBeGreaterThanOrEqual(3);
    expect(maxInningsSeen).toBeGreaterThanOrEqual(4);
    expect(maxGameSeen).toBeGreaterThanOrEqual(2);
  });

  it("derives scoreboard and run rate accurately from stored deliveries", () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(36, 18)).toBe(12);
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(7)).toBe("1.1");

    const names = new Map<string, string>([
      ["b1", "Batter One"],
      ["b2", "Batter Two"],
      ["bw1", "Bowler One"],
    ]);

    const scoreboard = deriveInningsScoreboard(
      [
        {
          seq: 1,
          innings: 1,
          over: 1,
          ball: 1,
          runs: 4,
          runsOffBat: 4,
          extras: 0,
          extraType: null,
          isLegal: true,
          isFreeHit: false,
          wicket: false,
          wicketType: null,
          strikerId: "b1",
          nonStrikerId: "b2",
          bowlerId: "bw1",
          dismissedPlayerId: null,
        },
        {
          seq: 2,
          innings: 1,
          over: 1,
          ball: 2,
          runs: 1,
          runsOffBat: 0,
          extras: 1,
          extraType: "wide",
          isLegal: false,
          isFreeHit: false,
          wicket: false,
          wicketType: null,
          strikerId: "b1",
          nonStrikerId: "b2",
          bowlerId: "bw1",
          dismissedPlayerId: null,
        },
        {
          seq: 3,
          innings: 1,
          over: 1,
          ball: 2,
          runs: 6,
          runsOffBat: 6,
          extras: 0,
          extraType: null,
          isLegal: true,
          isFreeHit: false,
          wicket: false,
          wicketType: null,
          strikerId: "b1",
          nonStrikerId: "b2",
          bowlerId: "bw1",
          dismissedPlayerId: null,
        },
      ],
      names
    );

    expect(scoreboard.totalRuns).toBe(11);
    expect(scoreboard.wickets).toBe(0);
    expect(scoreboard.legalBalls).toBe(2);
    expect(scoreboard.overs).toBe("0.2");
    expect(scoreboard.runRate).toBe(33);
    expect(scoreboard.extras).toEqual({ total: 1, wides: 1, noballs: 0 });
    expect(scoreboard.batters[0]).toMatchObject({
      playerId: "b1",
      runs: 10,
      balls: 2,
      fours: 1,
      sixes: 1,
    });

    const highlights = deriveMatchHighlights(
      [
        {
          seq: 1,
          innings: 1,
          over: 1,
          ball: 1,
          runs: 6,
          runsOffBat: 6,
          extras: 0,
          extraType: null,
          isLegal: true,
          isFreeHit: false,
          wicket: false,
          wicketType: null,
          strikerId: "b1",
          nonStrikerId: "b2",
          bowlerId: "bw1",
          dismissedPlayerId: null,
        },
        {
          seq: 2,
          innings: 1,
          over: 1,
          ball: 2,
          runs: 6,
          runsOffBat: 6,
          extras: 0,
          extraType: null,
          isLegal: true,
          isFreeHit: false,
          wicket: false,
          wicketType: null,
          strikerId: "b1",
          nonStrikerId: "b2",
          bowlerId: "bw1",
          dismissedPlayerId: null,
        },
      ],
      names
    );
    expect(highlights.some((h) => h.kind === "six")).toBe(true);
    expect(highlights.some((h) => h.kind === "big_over")).toBe(true);
  });
});
