"use client";

import { Flame, Sparkles, Trophy, Zap } from "lucide-react";
import { useState } from "react";
import type { MatchHighlight } from "../lib/api";
import { EmptyState } from "./ui/StateViews";

type HighlightFilter = "all" | "wicket" | "boundaries";

export function HighlightsPanel({
  highlights,
}: {
  highlights: MatchHighlight[];
}) {
  const [filter, setFilter] = useState<HighlightFilter>("all");

  const filtered = highlights.filter((h) => {
    if (filter === "wicket") return h.kind === "wicket";
    if (filter === "boundaries") return h.kind === "six" || h.kind === "four";
    return true;
  });

  const badgeFor = (kind: MatchHighlight["kind"]) => {
    switch (kind) {
      case "wicket":
        return {
          label: "WICKET",
          cls: "border-red-500/40 bg-red-500/15 text-red-300",
          Icon: Flame,
        };
      case "six":
        return {
          label: "SIX",
          cls: "border-[#00e676]/40 bg-[#00e676]/15 text-[#00e676]",
          Icon: Zap,
        };
      case "four":
        return {
          label: "FOUR",
          cls: "border-sky-400/40 bg-sky-500/15 text-sky-300",
          Icon: Sparkles,
        };
      case "big_over":
        return {
          label: "BIG OVER",
          cls: "border-amber-400/40 bg-amber-500/15 text-amber-300",
          Icon: Trophy,
        };
    }
  };

  return (
    <section
      aria-label="Match Highlights"
      className="rounded-xl border border-slate-800 bg-[#0d1424] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-white">Match Highlights</h2>
        <div className="flex gap-1">
          {(
            [
              ["all", "All"],
              ["wicket", "Wickets"],
              ["boundaries", "6s & 4s"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors motion-reduce:transition-none ${
                filter === key
                  ? "bg-[#00e676] text-[#070b14]"
                  : "bg-[#070b14] text-slate-300 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No highlights yet"
          description="Wickets, boundaries, and big overs will appear here automatically."
        />
      ) : (
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {filtered.map((h) => {
            const badge = badgeFor(h.kind);
            const Icon = badge.Icon;
            return (
              <div
                key={h.id}
                className="rounded-lg border border-slate-800/80 bg-[#070b14]/80 p-3"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    {badge.label}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    #{h.seq}
                  </span>
                </div>
                <p className="text-xs font-semibold text-white">{h.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{h.detail}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
