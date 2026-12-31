import {
  RECORDING_LIMITS,
  type RecordingMark,
  type RecordingMarkInput,
  recordingMarksReadSchema,
} from "@repo/features/recording-wire";
import { Duration, Effect, Option, Schema } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";

type RecordingSessionEffect<A> = Effect.Effect<A, RedisFailure | Schema.SchemaError, Redis>;

const SESSION_KEPT = Duration.hours(1);

const startSchema = Schema.Struct({
  machineId: Schema.NullOr(Schema.String),
  startedAtMs: Schema.Number,
});

const readStart = Schema.decodeUnknownEffect(startSchema);

const readMarks = Schema.decodeUnknownEffect(recordingMarksReadSchema);

const sessionKey = (conversationId: string) => `recording-session:${conversationId}`;

export function startRecordingSession(
  conversationId: string,
  machineId: string | undefined,
  startedAt: Date,
): RecordingSessionEffect<void> {
  const key = sessionKey(conversationId);

  const start: typeof startSchema.Type = {
    machineId: machineId ?? null,
    startedAtMs: startedAt.getTime(),
  };

  return Redis.use(({ use }) =>
    Effect.asVoid(
      use((client) =>
        client
          .multi()
          .del(key)
          .rpush(key, start)
          .pexpire(key, Duration.toMillis(SESSION_KEPT))
          .exec(),
      ),
    ),
  );
}

export function appendRecordingMark(
  conversationId: string,
  input: RecordingMarkInput,
  now: Date,
): RecordingSessionEffect<Option.Option<RecordingMark>> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const key = sessionKey(conversationId);
    const start = yield* use((client) => client.lindex(key, 0));

    if (start === null) return Option.none();
    const { startedAtMs } = yield* readStart(start);
    const mark: RecordingMark = { ...input, timeMs: Math.max(0, now.getTime() - startedAtMs) };

    const [length] = yield* use((client) =>
      client.multi().rpushx(key, mark).ltrim(key, 0, RECORDING_LIMITS.MAX_MARKS).exec(),
    );

    return length === 0 ? Option.none() : Option.some(mark);
  });
}

export function takeRecordingSessionMarks(
  conversationId: string,
  machineId?: string,
): RecordingSessionEffect<readonly RecordingMark[]> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;

    const [start, ...marks] = yield* use((client) =>
      client.lrange(sessionKey(conversationId), 0, -1),
    );

    if (start === undefined) return [];

    if (machineId !== undefined && (yield* readStart(start)).machineId !== machineId) return [];
    yield* clearRecordingSession(conversationId);

    return yield* readMarks(marks);
  });
}

export function clearRecordingSession(conversationId: string): RecordingSessionEffect<void> {
  return Redis.use(({ use }) =>
    Effect.asVoid(use((client) => client.del(sessionKey(conversationId)))),
  );
}
