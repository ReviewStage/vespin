import { Array as Arr, Clock, Duration, Effect, Option, Schema } from "effect";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { readLastActive, readPresences } from "./presence-store.js";

type HeldPushEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const HELD_PUSH_KEPT = Duration.hours(24);

const HOLDERS_KEY = "held-push-holders";

const HoldSubjectSchema = Schema.Union([
  Schema.Struct({ itemId: Schema.String }),
  Schema.Struct({ agentId: Schema.String, turnId: Schema.String }),
  Schema.Struct({ laterItemId: Schema.String }),
]);

export type HoldSubject = typeof HoldSubjectSchema.Type;

const TakenHoldSchema = Schema.Struct({ subject: HoldSubjectSchema, heldAt: Schema.Number });

export type TakenHold = typeof TakenHoldSchema.Type;

const decodeHolds = Schema.decodeUnknownEffect(Schema.Array(TakenHoldSchema));

export interface OverdueHolder {
  readonly userId: string;
  readonly dueAt: Date;
}

const holdsKey = ({ userId }: MemberDatabase) => `held-push:${userId}`;

function holdField(subject: HoldSubject): string {
  if ("itemId" in subject) return `item:${subject.itemId}`;

  return "laterItemId" in subject ? `later:${subject.laterItemId}` : `agent:${subject.agentId}`;
}

export function holdPush(db: MemberDatabase, subject: HoldSubject): HeldPushEffect<void> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const heldAt = yield* Clock.currentTimeMillis;
    const keptMs = Duration.toMillis(HELD_PUSH_KEPT);
    const hold: TakenHold = { subject, heldAt };

    yield* use((client) =>
      client
        .multi()
        .hsetex(holdsKey(db), { expiration: { px: keptMs } }, { [holdField(subject)]: hold })
        .zadd(HOLDERS_KEY, { score: heldAt, member: db.userId })
        .zremrangebyscore(HOLDERS_KEY, "-inf", heldAt - keptMs)
        .exec(),
    );
  });
}

export function takeAbsentHoldsOf(
  db: MemberDatabase,
  activeSince: Date,
): HeldPushEffect<readonly TakenHold[]> {
  return Effect.gen(function* () {
    const last = yield* readLastActive(db.userId);

    if (Option.exists(last, (at) => at > activeSince)) return [];
    const { use } = yield* Redis;

    const [holds] = yield* use((client) =>
      client.multi().hvals(holdsKey(db)).del(holdsKey(db)).zrem(HOLDERS_KEY, db.userId).exec(),
    );

    return yield* decodeHolds(holds);
  });
}

export function readOverdueHolders(
  dueBefore: Date,
  windowMs: number,
  limit: number,
): HeldPushEffect<readonly OverdueHolder[]> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const keptSince = (yield* Clock.currentTimeMillis) - Duration.toMillis(HELD_PUSH_KEPT);

    const overdue: OverdueHolder[] = [];

    for (let offset = 0, more = true; more && overdue.length < limit; offset += limit) {
      const page = yield* use((client) =>
        client.zrange<(string | number)[]>(
          HOLDERS_KEY,
          `(${keptSince}`,
          `(${dueBefore.getTime()}`,
          { byScore: true, withScores: true, offset, count: limit },
        ),
      );

      const holders = Arr.chunksOf(page, 2).map(([userId, heldAt]) => ({
        userId: String(userId),
        heldAt: Number(heldAt),
      }));

      const presences = yield* readPresences(holders.map(({ userId }) => userId));

      for (const { userId, heldAt } of holders) {
        const presentUntil = Option.match(presences.get(userId)?.activeAt ?? Option.none(), {
          onNone: () => 0,
          onSome: (at) => at.getTime() + windowMs,
        });

        const dueAt = new Date(Math.max(heldAt, presentUntil));

        if (dueAt < dueBefore) overdue.push({ userId, dueAt });
      }

      more = holders.length === limit;
    }

    return overdue.slice(0, limit);
  });
}

export function forgetHeldPushes(db: MemberDatabase): HeldPushEffect<void> {
  return Effect.flatMap(Redis, ({ use }) =>
    use((client) => client.multi().del(holdsKey(db)).zrem(HOLDERS_KEY, db.userId).exec()),
  );
}
