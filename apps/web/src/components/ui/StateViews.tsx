import { AlertTriangle, Loader2, Radio, RefreshCw, WifiOff } from "lucide-react";
import type { WsConnectionStatus } from "../../lib/wsClient";

export function LoadingCard({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#0d1424] p-8 text-sm text-slate-400"
    >
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none text-[#00e676]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-sm text-red-200"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-md border border-red-400/40 px-2.5 py-1 text-xs font-medium text-red-100 hover:bg-red-900/40"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-800 bg-[#0d1424]/60 p-6 text-center">
      <p className="text-sm font-medium text-slate-200">{title}</p>
      <p className="mt-1 text-xs text-slate-400">{description}</p>
    </div>
  );
}

export function ConnectionBadge({ status }: { status: WsConnectionStatus }) {
  if (status === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00e676]/40 bg-[#00e676]/10 px-2.5 py-1 text-xs font-semibold text-[#00e676]">
        <Radio className="h-3 w-3" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === "reconnecting" || status === "connecting") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
        <RefreshCw className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {status === "reconnecting" ? "RECONNECTING" : "CONNECTING"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-300">
      <WifiOff className="h-3 w-3" aria-hidden="true" />
      OFFLINE
    </span>
  );
}
