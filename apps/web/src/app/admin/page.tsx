"use client";

import { useQuery } from "@tanstack/react-query";
import { Play, Shield, Square, StepForward } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorBanner, LoadingCard } from "../../components/ui/StateViews";
import { api, ApiError } from "../../lib/api";
import { useAuthStore } from "../../store/authStore";

export default function AdminPage() {
  const router = useRouter();
  const { user, token, hydrated } = useAuthStore();
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (hydrated && (!user || user.role !== "admin")) {
      router.replace("/login");
    }
  }, [hydrated, user, router]);

  const overviewQuery = useQuery({
    queryKey: ["adminOverview", token],
    queryFn: () => api.getAdminOverview(token!),
    enabled: Boolean(token && user?.role === "admin"),
    refetchInterval: 5_000,
  });

  const handleSimAction = async (
    matchId: string,
    action: "start" | "stop" | "step"
  ) => {
    if (!token) return;
    setBusy(true);
    setActionMessage(null);
    try {
      const res = await api.simulate(matchId, action, token);
      setActionMessage(`Simulator '${matchId}': ${res.action} (${res.status})`);
      void overviewQuery.refetch();
    } catch (err) {
      setActionMessage(
        err instanceof ApiError ? err.message : "Simulator action failed"
      );
    } finally {
      setBusy(false);
    }
  };

  if (!hydrated || !user || user.role !== "admin") {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <LoadingCard label="Verifying admin access..." />
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex items-center gap-2">
        <Shield className="h-5 w-5 text-[#00e676]" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-white">Admin Console</h1>
      </div>

      {overviewQuery.isLoading ? (
        <LoadingCard label="Loading admin overview..." />
      ) : overviewQuery.isError || !overviewQuery.data ? (
        <ErrorBanner
          message="Failed to load admin overview."
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : (
        <>
          <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-5">
            <h2 className="mb-3 text-base font-semibold text-white">
              Match & Simulator Controls
            </h2>
            {actionMessage && (
              <p role="status" className="mb-3 text-xs text-[#00e676]">
                {actionMessage}
              </p>
            )}
            <div className="space-y-3">
              {overviewQuery.data.matches.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#070b14] p-4"
                >
                  <div>
                    <p className="font-semibold text-white">{m.title}</p>
                    <p className="text-xs text-slate-400 tabular-nums">
                      ID: {m.id} · Game {m.currentGame} · Innings {m.currentInnings} ·
                      Last Seq {m.lastSeq} ·{" "}
                      <span
                        className={
                          m.isSimulating ? "text-[#00e676]" : "text-amber-300"
                        }
                      >
                        {m.isSimulating ? "RUNNING" : "STOPPED"}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSimAction(m.id, "start")}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#00e676] px-3 py-1.5 text-xs font-semibold text-[#070b14] hover:bg-[#00c864] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Start
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSimAction(m.id, "stop")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      Stop
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSimAction(m.id, "step")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0d1424] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-[#00e676] disabled:opacity-50"
                    >
                      <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
                      Step
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-4">
              <p className="text-xs text-slate-400">Total Predictions</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {overviewQuery.data.predictionStats.total}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-4">
              <p className="text-xs text-slate-400">Scored</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {overviewQuery.data.predictionStats.scored}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-4">
              <p className="text-xs text-slate-400">Exact Hits</p>
              <p className="mt-1 text-2xl font-bold text-[#00e676] tabular-nums">
                {overviewQuery.data.predictionStats.exact}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-4">
              <p className="text-xs text-slate-400">Points Awarded</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {overviewQuery.data.predictionStats.totalPointsAwarded}
              </p>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-5">
              <h2 className="mb-3 text-base font-semibold text-white">
                Registered Users ({overviewQuery.data.users.length})
              </h2>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1.5 pr-2">Name</th>
                      <th className="py-1.5 pr-2">Email</th>
                      <th className="py-1.5">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {overviewQuery.data.users.map((u) => (
                      <tr key={u.id} className="text-slate-200">
                        <td className="py-1.5 pr-2 font-medium">{u.name}</td>
                        <td className="py-1.5 pr-2 text-slate-400">{u.email}</td>
                        <td className="py-1.5 uppercase text-[#00e676]">{u.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-5">
              <h2 className="mb-3 text-base font-semibold text-white">
                Recent Fan Chat Monitor
              </h2>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {overviewQuery.data.recentChat.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-800 bg-[#070b14] p-2.5 text-xs"
                  >
                    <div className="flex justify-between text-slate-400">
                      <span className="font-semibold text-white">
                        {c.userName} ({c.userEmail})
                      </span>
                      <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
                    </div>
                    <p className="mt-1 text-slate-200">{c.text}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
