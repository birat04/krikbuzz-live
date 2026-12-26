import { Redis } from "ioredis";
import type { WsServerEvent } from "@krikbuzz/shared";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import { getRedis } from "../config/redis.js";
import {
  registerBallCommittedHook,
  registerPredictionScoredHook,
} from "../simulator/runner.js";

export type MatchEventListener = (event: WsServerEvent) => void;

function channelForMatch(matchId: string): string {
  return `match:${matchId}:events`;
}

class MatchPubSubHub {
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<MatchEventListener>>();

  private async ensureSubscriber(): Promise<Redis> {
    if (!this.subscriber) {
      const env = getEnv();
      this.subscriber = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
      });

      this.subscriber.on("message", (channel: string, message: string) => {
        const set = this.listeners.get(channel);
        if (!set || set.size === 0) return;

        let parsed: WsServerEvent;
        try {
          parsed = JSON.parse(message) as WsServerEvent;
        } catch (err) {
          logger.error({ err, channel }, "Failed to parse Pub/Sub event JSON");
          return;
        }

        for (const listener of set) {
          try {
            listener(parsed);
          } catch (err) {
            logger.error({ err, channel }, "WebSocket listener threw error");
          }
        }
      });
    }

    if (this.subscriber.status === "wait") {
      await this.subscriber.connect();
    }
    return this.subscriber;
  }

  async subscribe(
    matchId: string,
    listener: MatchEventListener
  ): Promise<() => Promise<void>> {
    const channel = channelForMatch(matchId);
    const sub = await this.ensureSubscriber();

    let set = this.listeners.get(channel);
    const isFirst = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(listener);

    if (isFirst) {
      await sub.subscribe(channel);
    }

    return async () => {
      const currentSet = this.listeners.get(channel);
      if (!currentSet) return;
      currentSet.delete(listener);
      if (currentSet.size === 0) {
        this.listeners.delete(channel);
        if (this.subscriber && this.subscriber.status === "ready") {
          await this.subscriber.unsubscribe(channel).catch(() => {});
        }
      }
    };
  }

  async publish(matchId: string, event: WsServerEvent): Promise<void> {
    const redis = getRedis();
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.publish(channelForMatch(matchId), JSON.stringify(event));
  }

  async disconnect(): Promise<void> {
    this.listeners.clear();
    if (this.subscriber) {
      await this.subscriber.quit().catch(() => {});
      this.subscriber = null;
    }
  }
}

export const matchPubSub = new MatchPubSubHub();

let hookRegistered = false;
export function ensureBallPubSubHook(): void {
  if (hookRegistered) return;
  hookRegistered = true;
  registerBallCommittedHook(async (event) => {
    await matchPubSub.publish(event.matchId, event);
  });
  registerPredictionScoredHook(async (event) => {
    await matchPubSub.publish(event.matchId, event);
  });
}
