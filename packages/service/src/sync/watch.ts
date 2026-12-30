import type { SyncTopic } from "@repo/database/sync/notification";
import { Context, type Duration, Effect, Option, type Scope } from "effect";

const NO_TXIDS: readonly string[] = [];

export interface SyncWatch {
  readonly next: Effect.Effect<readonly string[]>;
  readonly nextOfAny: Effect.Effect<Effect.Effect<readonly string[]>>;
  readonly heardAt: Effect.Effect<Option.Option<number>>;
}

export interface SyncService {
  readonly watch: (
    topics: readonly SyncTopic[],
    fallback: Duration.Duration,
  ) => Effect.Effect<SyncWatch, never, Scope.Scope>;
}

export const clockWatch = (fallback: Duration.Duration): SyncWatch => {
  const next = Effect.as(Effect.sleep(fallback), NO_TXIDS);

  return { next, nextOfAny: Effect.succeed(next), heardAt: Effect.succeed(Option.none()) };
};

const CLOCK_SYNC: SyncService = {
  watch: (_topics, fallback) => Effect.succeed(clockWatch(fallback)),
};

export const Sync = Context.Reference<SyncService>("@repo/service/Sync", {
  defaultValue: () => CLOCK_SYNC,
});
