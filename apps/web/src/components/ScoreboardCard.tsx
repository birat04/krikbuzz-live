import type { BallRecord } from "@krikbuzz/shared";
import { Flame, MapPin, ShieldAlert } from "lucide-react";
import type { MatchDetail } from "../lib/api";
import type { WsConnectionStatus } from "../lib/wsClient";
import { ConnectionBadge } from "./ui/StateViews";

function formatBallBadge(b: BallRecord): { label: string; style: string } {
  if (b.wicket) {
    return {
      label: "W",
      style: "border-red-500/50 bg-red-500/20 text-red-200 font-bold",
    };
  }
  if (b.extraType === "wide") {
    return {
      label: "WD",
      style: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  if (b.extraType === "noball") {
    return {
      label: b.runsOffBat > 0 ? `NB+${b.runsOffBat}` : "NB",
      style: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  if (b.runsOffBat === 6) {
    return {
      label: "6",
      style: "border-[#00e676]/60 bg-[#00e676]/20 text-[#00e676] font-bold",
    };
  }
  if (b.runsOffBat === 4) {
    return {
      label: "4",
      style: "border-sky-400/50 bg-sky-500/20 text-sky-200 font-bold",
    };
  }
  return {
    label: String(b.runs),
    style: "border-slate-700 bg-slate-800/80 text-slate-200",
  };
}

export function ScoreboardCard({
  match,
  wsStatus,
}: {
  match: MatchDetail;
  wsStatus: WsConnectionStatus;
}) {
  const { scoreboard, currentInningsMeta, currentPlayers } = match;
  const battingTeam =
    currentInningsMeta?.battingTeamId === match.homeTeam.id
      ? match.homeTeam
      : match.awayTeam;
  const bowlingTeam =
    currentInningsMeta?.bowlingTeamId === match.homeTeam.id
      ? match.homeTeam
      : match.awayTeam;

  const target = currentInningsMeta?.targetRuns ?? null;
  const runsNeeded = target !== null ? Math.max(0, target - scoreboard.totalRuns) : null;
  const ballsRemaining = Math.max(
    0,
    match.oversPerInnings * 6 - scoreboard.legalBalls
  );

  // Partnership runs & balls since last wicket in recentBalls
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  for (let i = scoreboard.recentBalls.length - 1; i >= 0; i--) {
    const b = scoreboard.recentBalls[i]!;
    if (b.wicket) break;
    partnershipRuns += b.runs;
    if (b.isLegal) partnershipBalls += 1;
  }

  const strikerStats = currentPlayers.striker
    ? scoreboard.batters.find((b) => b.playerId === currentPlayers.striker?.id)
    : undefined;
  const nonStrikerStats = currentPlayers.nonStriker
    ? scoreboard.batters.find((b) => b.playerId === currentPlayers.nonStriker?.id)
    : undefined;
  const bowlerStats = currentPlayers.bowler
    ? scoreboard.bowlers.find((b) => b.playerId === currentPlayers.bowler?.id)
    : undefined;

  return (
    <section
      aria-label="Live Scoreboard"
      className="rounded-xl border border-slate-800 bg-[#0d1424] p-5 shadow-lg"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-300">
              Game {match.currentGame} · Innings {match.currentInnings}
            </span>
            {currentPlayers.isFreeHit && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">
                <Flame className="h-3 w-3" aria-hidden="true" />
                FREE HIT
              </span>
            )}
          </div>
          <h1 className="mt-1.5 text-xl font-bold text-white sm:text-2xl">
            {match.title}
          </h1>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {match.venue} · {match.format}
          </p>
        </div>
        <ConnectionBadge status={wsStatus} />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Batting: {battingTeam.name} ({battingTeam.shortName})
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums sm:text-5xl">
              {scoreboard.totalRuns}/{scoreboard.wickets}
            </span>
            <span className="text-lg font-medium text-slate-300 tabular-nums">
              ({scoreboard.overs} / {match.oversPerInnings} ov)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Bowling: {bowlingTeam.name} ({bowlingTeam.shortName})
          </p>
        </div>

        <div className="flex flex-wrap gap-3 sm:justify-end">
          <div className="rounded-lg border border-slate-800 bg-[#070b14] px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Run Rate
            </p>
            <p className="text-lg font-bold text-[#00e676] tabular-nums">
              {scoreboard.runRate.toFixed(2)}
            </p>
          </div>
          {target !== null && runsNeeded !== null && (
            <div className="rounded-lg border border-slate-800 bg-[#070b14] px-3 py-2">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Target {target}
              </p>
              <p className="text-sm font-semibold text-amber-300 tabular-nums">
                Need {runsNeeded} off {ballsRemaining}b
              </p>
            </div>
          )}
          <div className="rounded-lg border border-slate-800 bg-[#070b14] px-3 py-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Partnership
            </p>
            <p className="text-sm font-semibold text-slate-200 tabular-nums">
              {partnershipRuns} ({partnershipBalls}b)
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-3 border-t border-slate-800/80 pt-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800/80 bg-[#070b14]/60 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            Striker
          </p>
          <p className="mt-0.5 font-semibold text-white">
            {currentPlayers.striker?.name ?? "—"} *
          </p>
          <p className="text-xs text-slate-400 tabular-nums">
            {strikerStats ? `${strikerStats.runs} (${strikerStats.balls}b)` : "0 (0b)"}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-[#070b14]/60 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            Non-Striker
          </p>
          <p className="mt-0.5 font-semibold text-slate-200">
            {currentPlayers.nonStriker?.name ?? "—"}
          </p>
          <p className="text-xs text-slate-400 tabular-nums">
            {nonStrikerStats
              ? `${nonStrikerStats.runs} (${nonStrikerStats.balls}b)`
              : "0 (0b)"}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-[#070b14]/60 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            Bowler
          </p>
          <p className="mt-0.5 font-semibold text-slate-200">
            {currentPlayers.bowler?.name ?? "—"}
          </p>
          <p className="text-xs text-slate-400 tabular-nums">
            {bowlerStats
              ? `${bowlerStats.overs} ov · ${bowlerStats.runs}R · ${bowlerStats.wickets}W`
              : "0.0 ov"}
          </p>
        </div>
      </div>

      <div className="mt-4 border-t border-slate-800/80 pt-3">
        <p className="mb-2 text-xs font-medium text-slate-400">
          Recent Overs &amp; Deliveries
        </p>
        {scoreboard.recentBalls.length === 0 ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            Waiting for first delivery...
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {(() => {
              const overGroups: Array<{
                over: number;
                runs: number;
                balls: BallRecord[];
              }> = [];
              for (const b of scoreboard.recentBalls) {
                const last = overGroups[overGroups.length - 1];
                if (!last || last.over !== b.over) {
                  overGroups.push({ over: b.over, runs: b.runs, balls: [b] });
                } else {
                  last.balls.push(b);
                  last.runs += b.runs;
                }
              }
              return overGroups.map((group) => (
                <div
                  key={group.over}
                  className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#070b14]/80 px-2.5 py-1.5"
                >
                  <span className="mr-1 text-[11px] font-semibold text-slate-400 tabular-nums">
                    Ov {group.over}
                  </span>
                  {group.balls.map((b) => {
                    const badge = formatBallBadge(b);
                    return (
                      <span
                        key={b.seq}
                        title={`Over ${b.over - 1}.${b.ball} (seq ${b.seq})`}
                        className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md border px-1.5 text-xs tabular-nums ${badge.style}`}
                      >
                        {badge.label}
                      </span>
                    );
                  })}
                  <span className="ml-1 text-[11px] font-medium text-slate-400 tabular-nums">
                    = {group.runs}
                  </span>
                </div>
              ));
            })()}
          </div>
        )}
      </div>
    </section>
  );
}
