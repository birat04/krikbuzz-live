"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Radio } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { EmptyState, ErrorBanner, LoadingCard } from "../components/ui/StateViews";

export default function MatchCentrePage() {
  const matchesQuery = useQuery({
    queryKey: ["matches"],
    queryFn: () => api.listMatches().then((r) => r.matches),
    refetchInterval: 4_000,
  });

  const commentaryQuery = useQuery({
    queryKey: ["commentary", "demo"],
    queryFn: () => api.getCommentary("demo").then((r) => r.commentary),
    refetchInterval: 4_000,
  });

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00e676]/40 bg-[#00e676]/10 px-2.5 py-0.5 text-xs font-semibold text-[#00e676]">
              <Radio className="h-3 w-3" aria-hidden="true" />
              LIVE MATCH CENTRE
            </span>
            <h1 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
              Real-Time Cricket Broadcast
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Ball-by-ball WebSocket updates, over predictions, fan chat, and
              grounded AI match insights.
            </p>
          </div>
          <Link
            href="/matches/demo"
            className="inline-flex items-center gap-2 rounded-lg bg-[#00e676] px-4 py-2.5 text-sm font-semibold text-[#070b14] hover:bg-[#00c864]"
          >
            Open Live Dashboard
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {matchesQuery.isLoading ? (
        <LoadingCard label="Loading matches..." />
      ) : matchesQuery.isError ? (
        <ErrorBanner
          message="Could not load matches from API."
          onRetry={() => void matchesQuery.refetch()}
        />
      ) : !matchesQuery.data || matchesQuery.data.length === 0 ? (
        <EmptyState
          title="No matches available"
          description="Seed the database to start the demo match."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {matchesQuery.data.map((m) => {
            const battingTeam =
              m.scoreboard.battingTeamId === m.homeTeam.id
                ? m.homeTeam
                : m.awayTeam;
            const bowlingTeam =
              m.scoreboard.bowlingTeamId === m.homeTeam.id
                ? m.homeTeam
                : m.awayTeam;

            return (
              <Link
                key={m.id}
                href={`/matches/${m.id}`}
                className="group rounded-xl border border-slate-800 bg-[#0d1424] p-5 transition-colors motion-reduce:transition-none hover:border-[#00e676]/60"
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Game {m.currentGame} · Innings {m.currentInnings} · {m.format}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#00e676]">
                    <Radio className="h-3 w-3" aria-hidden="true" />
                    {m.status.toUpperCase()}
                  </span>
                </div>

                <h2 className="mt-2 text-lg font-bold text-white group-hover:text-[#00e676]">
                  {m.title}
                </h2>
                <p className="text-xs text-slate-400">{m.venue}</p>

                <div className="mt-4 flex items-baseline justify-between border-t border-slate-800/80 pt-3">
                  <div>
                    <p className="text-xs text-slate-400">
                      {battingTeam.shortName} batting vs {bowlingTeam.shortName}
                    </p>
                    <p className="mt-0.5 text-3xl font-extrabold text-white tabular-nums">
                      {m.scoreboard.totalRuns}/{m.scoreboard.wickets}{" "}
                      <span className="text-sm font-normal text-slate-400">
                        ({m.scoreboard.overs} ov)
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] uppercase text-slate-400">CRR</p>
                    <p className="text-base font-bold text-[#00e676] tabular-nums">
                      {m.scoreboard.runRate.toFixed(2)}
                    </p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-5">
        <h2 className="mb-3 text-base font-semibold text-white">
          Latest Commentary
        </h2>
        {!commentaryQuery.data || commentaryQuery.data.length === 0 ? (
          <EmptyState
            title="Commentary will appear shortly"
            description="Deliveries are narrated asynchronously as the match progresses."
          />
        ) : (
          <div className="space-y-2">
            {[...commentaryQuery.data]
              .reverse()
              .slice(0, 5)
              .map((c) => (
                <div
                  key={c.ballSeq}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#070b14] p-3 text-sm text-slate-200"
                >
                  <p>
                    <span className="mr-2 font-mono text-xs text-[#00e676]">
                      #{c.ballSeq}
                    </span>
                    {c.text}
                  </p>
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                    {c.source === "gemini" ? "AI" : "Template"}
                  </span>
                </div>
              ))}
          </div>
        )}
      </section>
    </main>
  );
}
