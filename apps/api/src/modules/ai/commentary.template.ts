import type { BallEvent } from "@krikbuzz/shared";

export function buildTemplateCommentary(ball: BallEvent): string {
  const bowler = ball.bowlerName ?? "The bowler";
  const striker = ball.strikerName ?? "the batter";
  const overBall = `${ball.over - 1}.${ball.ball}`;
  const freeHitTag = ball.isFreeHit ? " (Free Hit)" : "";

  if (ball.wicket) {
    const dismissal = ball.wicketType ? ball.wicketType.replace("_", " ") : "out";
    return `${overBall}${freeHitTag}: WICKET! ${bowler} strikes — ${striker} is ${dismissal}!`;
  }

  if (ball.extraType === "wide") {
    return `${overBall}: Wide ball from ${bowler}, ${ball.runs} extra run${ball.runs === 1 ? "" : "s"} added.`;
  }

  if (ball.extraType === "noball") {
    const batRuns = ball.runsOffBat ?? 0;
    return `${overBall}: NO BALL by ${bowler}! ${batRuns > 0 ? `${striker} scores ${batRuns} off the bat. ` : ""}Free hit coming up!`;
  }

  const batRuns = ball.runsOffBat ?? ball.runs;
  if (batRuns === 6) {
    return `${overBall}${freeHitTag}: SIX! ${striker} launches ${bowler} high over the ropes!`;
  }
  if (batRuns === 4) {
    return `${overBall}${freeHitTag}: FOUR! ${striker} pierces the field off ${bowler}!`;
  }
  if (batRuns === 0) {
    return `${overBall}${freeHitTag}: Dot ball — ${bowler} keeps ${striker} quiet.`;
  }

  return `${overBall}${freeHitTag}: ${striker} works ${bowler} for ${batRuns} run${batRuns === 1 ? "" : "s"}.`;
}
