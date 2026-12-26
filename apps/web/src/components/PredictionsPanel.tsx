"use client";

import type { LeaderboardEntry, PredictionBucket } from "@krikbuzz/shared";
import { Lock, Trophy, Unlock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, ApiError, type MatchDetail, type MyPredictionItem } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import { EmptyState } from "./ui/StateViews";

const BUCKETS: PredictionBucket[] = ["0-5", "6-10", "11+"];

export function PredictionsPanel({
  match,
  myPredictions,
  leaderboard,
  onPredictionCreated,
}: {
  match: MatchDetail;
  myPredictions: MyPredictionItem[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated: () => void;
}) {
  const { user, token } = useAuthStore();
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Determine next open over
  const currentBall =
    match.scoreboard.recentBalls[match.scoreboard.recentBalls.length - 1];
  const currentOver = currentBall ? currentBall.over : 1;
  const hasBallsInCurrentOver = Boolean(
    currentBall && currentBall.innings === match.currentInnings
  );
  const targetOver = hasBallsInCurrentOver
    ? Math.min(match.oversPerInnings, currentOver + 1)
    : 1;
  const isOverLocked =
    hasBallsInCurrentOver && currentOver >= match.oversPerInnings;

  const existingForTarget = myPredictions.find(
    (p) => p.innings === match.currentInnings && p.over === targetOver
  );

  const handleSubmit = async () => {
    if (!token) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.placePrediction(
        match.id,
        {
          innings: match.currentInnings,
          over: targetOver,
          bucket: selectedBucket,
        },
        token
      );
      setFeedback({
        type: "success",
        text: `Locked in "${selectedBucket}" for Innings ${match.currentInnings}, Over ${targetOver}.`,
      });
      onPredictionCreated();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to submit prediction";
      setFeedback({ type: "error", text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Over Prediction"
        className="rounded-xl border border-slate-800 bg-[#0d1424] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Over {targetOver} Prediction
            </h2>
            <p className="text-xs text-slate-400">
              Innings {match.currentInnings} · Predict total runs (incl. extras)
            </p>
          </div>
          {isOverLocked || existingForTarget ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {existingForTarget ? "SUBMITTED" : "LOCKED"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#00e676]/40 bg-[#00e676]/10 px-2.5 py-0.5 text-xs font-medium text-[#00e676]">
              <Unlock className="h-3 w-3" aria-hidden="true" />
              OPEN
            </span>
          )}
        </div>

        {!user ? (
          <div className="mt-3 rounded-lg border border-slate-800 bg-[#070b14] p-3 text-xs text-slate-300">
            <Link href="/login" className="font-semibold text-[#00e676] underline">
              Log in
            </Link>{" "}
            or{" "}
            <Link href="/signup" className="font-semibold text-[#00e676] underline">
              sign up
            </Link>{" "}
            to submit over predictions and earn leaderboard points.
          </div>
        ) : existingForTarget ? (
          <div className="mt-3 rounded-lg border border-slate-800 bg-[#070b14] p-3 text-sm text-slate-200">
            Your pick:{" "}
            <span className="font-bold text-[#00e676]">
              {existingForTarget.bucket}
            </span>{" "}
            runs
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Run bucket">
              {BUCKETS.map((bucket) => {
                const active = selectedBucket === bucket;
                return (
                  <button
                    key={bucket}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={isOverLocked || submitting}
                    onClick={() => setSelectedBucket(bucket)}
                    className={`rounded-lg border px-3 py-2 text-sm font-semibold tabular-nums transition-colors motion-reduce:transition-none ${
                      active
                        ? "border-[#00e676] bg-[#00e676]/15 text-[#00e676]"
                        : "border-slate-700 bg-[#070b14] text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    {bucket}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={isOverLocked || submitting}
              onClick={handleSubmit}
              className="w-full rounded-lg bg-[#00e676] px-4 py-2 text-sm font-semibold text-[#070b14] hover:bg-[#00c864] disabled:opacity-50"
            >
              {submitting ? "Submitting..." : `Predict ${selectedBucket} Runs`}
            </button>
          </div>
        )}

        {feedback && (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={`mt-2 text-xs ${
              feedback.type === "error" ? "text-red-300" : "text-[#00e676]"
            }`}
          >
            {feedback.text}
          </p>
        )}

        {user && myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800/80 pt-3">
            <p className="mb-2 text-xs font-medium text-slate-400">
              My Recent Predictions
            </p>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {myPredictions.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded bg-[#070b14] px-2.5 py-1.5 text-xs"
                >
                  <span className="text-slate-300 tabular-nums">
                    Inn {p.innings} · Ov {p.over}:{" "}
                    <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.result ? (
                    p.result.isVoid ? (
                      <span className="text-slate-400">Void (0 pts)</span>
                    ) : (
                      <span
                        className={
                          p.result.isExact
                            ? "font-semibold text-[#00e676]"
                            : "text-slate-300"
                        }
                      >
                        Actual {p.result.actualRuns} ({p.result.points} pts)
                      </span>
                    )
                  ) : (
                    <span className="text-amber-300">Pending</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section
        aria-label="Leaderboard"
        className="rounded-xl border border-slate-800 bg-[#0d1424] p-4"
      >
        <div className="mb-3 flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#00e676]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Leaderboard</h2>
        </div>
        {leaderboard.length === 0 ? (
          <EmptyState
            title="No scores yet"
            description="Points appear here once predicted overs finish."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-2">Rank</th>
                  <th className="py-1.5 pr-2">Fan</th>
                  <th className="py-1.5 pr-2 text-right">Exact</th>
                  <th className="py-1.5 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {leaderboard.slice(0, 10).map((entry) => (
                  <tr key={entry.userId} className="text-slate-200">
                    <td className="py-1.5 pr-2 font-semibold text-[#00e676]">
                      #{entry.rank}
                    </td>
                    <td className="py-1.5 pr-2 font-medium">{entry.name}</td>
                    <td className="py-1.5 pr-2 text-right text-slate-400">
                      {entry.exactPredictions}
                    </td>
                    <td className="py-1.5 text-right font-bold text-white">
                      {entry.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
