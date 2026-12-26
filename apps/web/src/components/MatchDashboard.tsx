"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type ChatItem, type CommentaryItem } from "../lib/api";
import { clientEnv } from "../lib/env";
import { MatchWsClient, type WsConnectionStatus } from "../lib/wsClient";
import { useAuthStore } from "../store/authStore";
import { ChatAndAskPanel } from "./ChatAndAskPanel";
import { HighlightsPanel } from "./HighlightsPanel";
import { PredictionsPanel } from "./PredictionsPanel";
import { ScoreboardCard } from "./ScoreboardCard";
import { EmptyState, ErrorBanner, LoadingCard } from "./ui/StateViews";

type MobileTab = "overview" | "highlights" | "predictions" | "chat" | "scorecard";

export function MatchDashboard({ matchId }: { matchId: string }) {
  const queryClient = useQueryClient();
  const { token } = useAuthStore();
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [mobileTab, setMobileTab] = useState<MobileTab>("overview");
  const [liveCommentary, setLiveCommentary] = useState<CommentaryItem[]>([]);
  const [liveChat, setLiveChat] = useState<ChatItem[]>([]);

  const matchQuery = useQuery({
    queryKey: ["match", matchId],
    queryFn: () => api.getMatch(matchId).then((r) => r.match),
  });

  const commentaryQuery = useQuery({
    queryKey: ["commentary", matchId],
    queryFn: () => api.getCommentary(matchId).then((r) => r.commentary),
  });

  const chatQuery = useQuery({
    queryKey: ["chat", matchId],
    queryFn: () => api.getChat(matchId).then((r) => r.messages),
  });

  const leaderboardQuery = useQuery({
    queryKey: ["leaderboard", matchId],
    queryFn: () => api.getLeaderboard(matchId).then((r) => r.leaderboard),
  });

  const myPredictionsQuery = useQuery({
    queryKey: ["myPredictions", matchId, token],
    queryFn: () =>
      token
        ? api.getMyPredictions(matchId, token).then((r) => r.predictions)
        : Promise.resolve([]),
    enabled: Boolean(token),
  });

  useEffect(() => {
    if (commentaryQuery.data) {
      setLiveCommentary(commentaryQuery.data);
    }
  }, [commentaryQuery.data]);

  useEffect(() => {
    if (chatQuery.data) {
      setLiveChat(chatQuery.data);
    }
  }, [chatQuery.data]);

  const initialSeq = matchQuery.data?.lastSeq;

  useEffect(() => {
    if (initialSeq === undefined) return;

    const client = new MatchWsClient({
      wsBaseUrl: clientEnv.NEXT_PUBLIC_WS_URL,
      matchId,
      initialSince: initialSeq,
      onStatusChange: setWsStatus,
      onReconnected: () => {
        void queryClient.invalidateQueries({ queryKey: ["match", matchId] });
        void queryClient.invalidateQueries({ queryKey: ["commentary", matchId] });
        void queryClient.invalidateQueries({ queryKey: ["chat", matchId] });
        void queryClient.invalidateQueries({ queryKey: ["leaderboard", matchId] });
        void queryClient.invalidateQueries({ queryKey: ["myPredictions", matchId] });
      },
      onEvent: (event) => {
        if (event.type === "ball") {
          void queryClient.invalidateQueries({ queryKey: ["match", matchId] });
        } else if (event.type === "commentary") {
          setLiveCommentary((prev) => {
            if (prev.some((c) => c.ballSeq === event.ballSeq)) return prev;
            return [...prev, event].slice(-50);
          });
        } else if (event.type === "chat") {
          setLiveChat((prev) => {
            if (prev.some((m) => m.id === event.id)) return prev;
            return [...prev, event].slice(-100);
          });
        } else if (event.type === "prediction_result") {
          void queryClient.invalidateQueries({ queryKey: ["leaderboard", matchId] });
          void queryClient.invalidateQueries({ queryKey: ["myPredictions", matchId] });
        }
      },
    });

    client.connect();
    return () => client.disconnect();
  }, [matchId, initialSeq !== undefined, queryClient]);

  if (matchQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        <LoadingCard label="Loading live match dashboard..." />
      </div>
    );
  }

  if (matchQuery.isError || !matchQuery.data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        <ErrorBanner
          message={
            matchQuery.error instanceof Error
              ? matchQuery.error.message
              : "Failed to load match"
          }
          onRetry={() => void matchQuery.refetch()}
        />
      </div>
    );
  }

  const match = matchQuery.data;
  const commentaryDescending = [...liveCommentary].reverse();

  const commentarySection = (
    <section
      aria-label="Ball-by-Ball Commentary"
      className="rounded-xl border border-slate-800 bg-[#0d1424] p-4"
    >
      <h2 className="mb-3 text-base font-semibold text-white">
        Ball-by-Ball Commentary
      </h2>
      {commentaryDescending.length === 0 ? (
        <EmptyState
          title="No commentary yet"
          description="Commentary updates automatically as deliveries are bowled."
        />
      ) : (
        <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
          {commentaryDescending.map((c) => (
            <div
              key={c.ballSeq}
              className="rounded-lg border border-slate-800/80 bg-[#070b14]/80 p-3"
            >
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-mono text-[#00e676]">#{c.ballSeq}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase">
                  {c.source === "gemini" ? "AI" : "Template"}
                </span>
              </div>
              <p className="text-sm text-slate-200">{c.text}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const scorecardSection = (
    <section
      aria-label="Innings Scorecard"
      className="rounded-xl border border-slate-800 bg-[#0d1424] p-4 space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-white">
          Innings {match.currentInnings} Scorecard
        </h2>
        <span className="text-xs text-slate-400 tabular-nums">
          Extras: {match.scoreboard.extras.total} (WD {match.scoreboard.extras.wides},
          NB {match.scoreboard.extras.noballs})
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-1.5 pr-2">Batter</th>
              <th className="py-1.5 pr-2 text-right">R</th>
              <th className="py-1.5 pr-2 text-right">B</th>
              <th className="py-1.5 pr-2 text-right">4s</th>
              <th className="py-1.5 text-right">6s</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 tabular-nums">
            {match.scoreboard.batters.map((b) => (
              <tr key={b.playerId} className="text-slate-200">
                <td className="py-1.5 pr-2">
                  <span className="font-medium">{b.name}</span>
                  {b.isOut && (
                    <span className="ml-1.5 text-[10px] text-red-400">
                      ({b.wicketType?.replace("_", " ") ?? "out"})
                    </span>
                  )}
                </td>
                <td className="py-1.5 pr-2 text-right font-semibold">{b.runs}</td>
                <td className="py-1.5 pr-2 text-right text-slate-400">{b.balls}</td>
                <td className="py-1.5 pr-2 text-right text-slate-400">{b.fours}</td>
                <td className="py-1.5 text-right text-slate-400">{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto border-t border-slate-800 pt-3">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-1.5 pr-2">Bowler</th>
              <th className="py-1.5 pr-2 text-right">O</th>
              <th className="py-1.5 pr-2 text-right">R</th>
              <th className="py-1.5 pr-2 text-right">W</th>
              <th className="py-1.5 text-right">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 tabular-nums">
            {match.scoreboard.bowlers.map((bw) => (
              <tr key={bw.playerId} className="text-slate-200">
                <td className="py-1.5 pr-2 font-medium">{bw.name}</td>
                <td className="py-1.5 pr-2 text-right text-slate-400">{bw.overs}</td>
                <td className="py-1.5 pr-2 text-right">{bw.runs}</td>
                <td className="py-1.5 pr-2 text-right font-semibold text-[#00e676]">
                  {bw.wickets}
                </td>
                <td className="py-1.5 text-right text-slate-400">
                  {bw.economy.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <ScoreboardCard match={match} wsStatus={wsStatus} />

      {/* Mobile Tabs */}
      <div
        role="tablist"
        aria-label="Match sections"
        className="grid grid-cols-5 gap-1 rounded-xl border border-slate-800 bg-[#0d1424] p-1 lg:hidden"
      >
        {(
          [
            ["overview", "Comm"],
            ["highlights", "Highlights"],
            ["predictions", "Predict"],
            ["chat", "Chat"],
            ["scorecard", "Scorecard"],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={mobileTab === tabKey}
            onClick={() => setMobileTab(tabKey)}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors motion-reduce:transition-none ${
              mobileTab === tabKey
                ? "bg-[#00e676] text-[#070b14]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mobile Content */}
      <div className="lg:hidden">
        {mobileTab === "overview" && commentarySection}
        {mobileTab === "highlights" && (
          <HighlightsPanel highlights={match.highlights} />
        )}
        {mobileTab === "predictions" && (
          <PredictionsPanel
            match={match}
            myPredictions={myPredictionsQuery.data ?? []}
            leaderboard={leaderboardQuery.data ?? []}
            onPredictionCreated={() => {
              void myPredictionsQuery.refetch();
            }}
          />
        )}
        {mobileTab === "chat" && (
          <ChatAndAskPanel matchId={matchId} messages={liveChat} />
        )}
        {mobileTab === "scorecard" && scorecardSection}
      </div>

      {/* Desktop Multi-Column Layout */}
      <div className="hidden gap-5 lg:grid lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-5">
          {commentarySection}
          <HighlightsPanel highlights={match.highlights} />
          {scorecardSection}
        </div>
        <div className="lg:col-span-3">
          <PredictionsPanel
            match={match}
            myPredictions={myPredictionsQuery.data ?? []}
            leaderboard={leaderboardQuery.data ?? []}
            onPredictionCreated={() => {
              void myPredictionsQuery.refetch();
            }}
          />
        </div>
        <div className="lg:col-span-4">
          <ChatAndAskPanel matchId={matchId} messages={liveChat} />
        </div>
      </div>
    </main>
  );
}
