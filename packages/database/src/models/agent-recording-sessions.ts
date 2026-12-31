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

const TAKE_SESSION = `
local entries = redis.call("LRANGE", KEYS[1], 0, -1)
if #entries == 0 then return entries end
if ARGV[1] ~= "" and cjson.decode(entries[1]).machineId ~= ARGV[1] then return {} end
redis.call("DEL", KEYS[1])
return entries
`;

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
  return Redis.use(({ use }) =>
    use((client) =>
      client.eval<[string], unknown[]>(
        TAKE_SESSION,
        [sessionKey(conversationId)],
        [machineId ?? ""],
      ),
    ),
  ).pipe(Effect.flatMap(([, ...marks]) => readMarks(marks)));
}

export function clearRecordingSession(
  ...conversationIds: readonly string[]
): RecordingSessionEffect<void> {
  return Redis.use(({ use }) =>
    Effect.asVoid(use((client) => client.del(...conversationIds.map(sessionKey)))),
  );
}
