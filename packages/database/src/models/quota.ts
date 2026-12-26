import { sql } from "drizzle-orm";
import { type Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { hostedUsage } from "../schemas/usage.js";

export function utcDayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

const ONE_MORE_CALL = sql`${hostedUsage.calls} + 1`;

const DictationUsageWriteSchema = Schema.Struct({
  userId: Schema.String,
  day: Schema.String,
  seconds: Schema.Number,
});

const spendDictationUsage = SqlSchema.void({
  Request: DictationUsageWriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(hostedUsage)
        .values({ userId: write.userId, day: write.day, calls: 1, dictationSeconds: write.seconds })
        .onConflictDoUpdate({
          target: [hostedUsage.userId, hostedUsage.day],
          set: {
            calls: ONE_MORE_CALL,
            dictationSeconds: sql`${hostedUsage.dictationSeconds} + ${write.seconds}`,
          },
        }),
    ),
});

export function spendDictationMeter(
  db: MemberDatabase,
  { seconds, now }: { readonly seconds: number; readonly now: number },
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return spendDictationUsage({ userId: db.userId, day: utcDayKey(now), seconds });
}

const VoiceUsageWriteSchema = Schema.Struct({
  userId: Schema.String,
  day: Schema.String,
  seconds: Schema.Number,
});

const spendVoiceUsage = SqlSchema.void({
  Request: VoiceUsageWriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(hostedUsage)
        .values({ userId: write.userId, day: write.day, calls: 1, voiceSeconds: write.seconds })
        .onConflictDoUpdate({
          target: [hostedUsage.userId, hostedUsage.day],
          set: {
            calls: ONE_MORE_CALL,
            voiceSeconds: sql`${hostedUsage.voiceSeconds} + ${write.seconds}`,
          },
        }),
    ),
});

export function spendVoiceMeter(input: {
  readonly userId: string;
  readonly seconds: number;
  readonly now: number;
}): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return spendVoiceUsage({
    userId: input.userId,
    day: utcDayKey(input.now),
    seconds: input.seconds,
  });
}
