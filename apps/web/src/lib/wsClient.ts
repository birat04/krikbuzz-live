import { WsServerEventSchema, type WsServerEvent } from "@krikbuzz/shared";

export type WsConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface MatchWsClientOptions {
  wsBaseUrl: string;
  matchId: string;
  initialSince?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  onStatusChange?: (status: WsConnectionStatus) => void;
  onEvent: (event: WsServerEvent) => void;
  onReconnected?: () => void;
}

export function computeBackoffMs(
  attempt: number,
  baseMs = 500,
  maxMs = 15_000,
  randomFn: () => number = Math.random
): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.floor(randomFn() * Math.min(1000, exp * 0.3));
  return Math.min(maxMs, exp + jitter);
}

export class MatchWsClient {
  private ws: WebSocket | null = null;
  private lastAppliedSeq: number;
  private attempt = 0;
  private hasConnectedOnce = false;
  private stopped = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly opts: MatchWsClientOptions;

  constructor(opts: MatchWsClientOptions) {
    this.opts = opts;
    this.lastAppliedSeq = opts.initialSince ?? 0;
  }

  getLastAppliedSeq(): number {
    return this.lastAppliedSeq;
  }

  connect(): void {
    this.stopped = false;
    this.openSocket();
  }

  disconnect(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.opts.onStatusChange?.("disconnected");
  }

  private openSocket(): void {
    if (this.stopped) return;
    this.opts.onStatusChange?.(
      this.hasConnectedOnce ? "reconnecting" : "connecting"
    );

    const url = `${this.opts.wsBaseUrl.replace(/\/$/, "")}/ws?matchId=${encodeURIComponent(
      this.opts.matchId
    )}&since=${this.lastAppliedSeq}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.attempt = 0;
      this.opts.onStatusChange?.("connected");
      if (wasReconnect) {
        this.opts.onReconnected?.();
      }
    };

    ws.onmessage = (msgEvent) => {
      try {
        const raw = JSON.parse(String(msgEvent.data));
        const parsed = WsServerEventSchema.safeParse(raw);
        if (!parsed.success) return;

        const event = parsed.data;
        if (event.type === "ball") {
          if (event.seq <= this.lastAppliedSeq) {
            return; // Ignore duplicate or stale seq
          }
          this.lastAppliedSeq = event.seq;
        }
        this.opts.onEvent(event);
      } catch {
        // Ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.ws = null;
      if (this.stopped) {
        this.opts.onStatusChange?.("disconnected");
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose will handle reconnect
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delay = computeBackoffMs(
      this.attempt,
      this.opts.baseBackoffMs ?? 500,
      this.opts.maxBackoffMs ?? 15_000
    );
    this.attempt += 1;
    this.opts.onStatusChange?.("reconnecting");
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }
}
