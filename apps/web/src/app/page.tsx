import { Activity } from "lucide-react";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center px-4 py-12">
      <div className="w-full rounded-xl border border-slate-800 bg-[#0d1424] p-8 shadow-lg">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#00e676]/15 text-[#00e676]">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Krikbuzz Live
            </h1>
            <p className="text-sm text-slate-400">
              Real-time cricket match centre — Phase 1 foundation ready
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
