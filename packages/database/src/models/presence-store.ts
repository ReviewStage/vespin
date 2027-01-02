import { Clock, Duration, Effect, Option } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";

type PresenceEffect<A> = Effect.Effect<A, RedisFailure, Redis>;

const LONGEST_IDLE_LOOKBACK = Duration.weeks(1);

export const PRESENCE_KEPT = Duration.sum(LONGEST_IDLE_LOOKBACK, Duration.days(1));

export const PRESENCE_KEY = {
  ACTIVE: "presence:active:",
  MESSAGED: "presence:messaged:",
} as const;

export interface Presence {
  readonly activeAt: Option.Option<Date>;
  readonly messagedAt: Option.Option<Date>;
}

const ABSENT: Presence = { activeAt: Option.none(), messagedAt: Option.none() };

const stamp = (key: string): PresenceEffect<void> =>
  Effect.gen(function* () {
    const redis = yield* Redis;
    const now = yield* Clock.currentTimeMillis;

    yield* redis.use((client) => client.set(key, now, { px: Duration.toMillis(PRESENCE_KEPT) }));
  });

const instantOf = (stamped: number | null | undefined) =>
  Option.map(Option.fromNullishOr(stamped), (at) => new Date(at));

export function stampPresence(userId: string): PresenceEffect<void> {
  return stamp(`${PRESENCE_KEY.ACTIVE}${userId}`);
}

export function stampMessaged(userId: string): PresenceEffect<void> {
  return stamp(`${PRESENCE_KEY.MESSAGED}${userId}`);
}

export function readPresences(
  userIds: readonly string[],
): PresenceEffect<ReadonlyMap<string, Presence>> {
  if (userIds.length === 0) return Effect.succeed(new Map());

  return Effect.gen(function* () {
    const redis = yield* Redis;

    const stamps = yield* redis.use((client) =>
      client.mget<(number | null)[]>(
        userIds.flatMap((userId) => [
          `${PRESENCE_KEY.ACTIVE}${userId}`,
          `${PRESENCE_KEY.MESSAGED}${userId}`,
        ]),
      ),
    );

    return new Map(
      userIds.map((userId, index) => [
        userId,
        { activeAt: instantOf(stamps[index * 2]), messagedAt: instantOf(stamps[index * 2 + 1]) },
      ]),
    );
  });
}

const presenceOf = (userId: string): PresenceEffect<Presence> =>
  Effect.map(readPresences([userId]), (presences) => presences.get(userId) ?? ABSENT);

export function readLastActive(userId: string): PresenceEffect<Option.Option<Date>> {
  return Effect.map(presenceOf(userId), ({ activeAt }) => activeAt);
}

export function memberActiveSince(
  { userId }: MemberDatabase,
  since: Date,
): PresenceEffect<boolean> {
  return Effect.map(presenceOf(userId), ({ activeAt, messagedAt }) =>
    [activeAt, messagedAt].some(Option.exists((at) => at >= since)),
  );
}

export function forgetPresence({ userId }: MemberDatabase): PresenceEffect<void> {
  return Effect.flatMap(Redis, (redis) =>
    redis.use((client) =>
      client.del(`${PRESENCE_KEY.ACTIVE}${userId}`, `${PRESENCE_KEY.MESSAGED}${userId}`),
    ),
  );
}
