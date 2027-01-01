import { createHash } from "node:crypto";
import { Duration, Effect, Schema } from "effect";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";

type StateEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface OwnedPhone {
  readonly userId: string;
  readonly pushDeviceId: string;
}

export interface DuePhone extends OwnedPhone {
  readonly dueAt: Date;
}

const LIVE_ACTIVITY_STATE_KEPT = Duration.days(30);

const DUE_KEY = "live-activity:due";

const stateKey = ({ userId, pushDeviceId }: OwnedPhone) =>
  `live-activity:state:${userId}:${pushDeviceId}`;

const dueMember = ({ userId, pushDeviceId }: OwnedPhone) => `${userId}:${pushDeviceId}`;

function phoneOfMember(member: string): OwnedPhone {
  const split = member.lastIndexOf(":");

  return { userId: member.slice(0, split), pushDeviceId: member.slice(split + 1) };
}

const StoredStateSchema = Schema.Struct({
  startedAt: Schema.optionalKey(Schema.DateFromMillis),
  sentAt: Schema.optionalKey(Schema.DateFromMillis),
  sentState: Schema.optionalKey(Schema.String),
  widgetSentAt: Schema.optionalKey(Schema.DateFromMillis),
  widgetSentState: Schema.optionalKey(Schema.String),
});

const decodeStored = Schema.decodeUnknownEffect(
  Schema.Tuple([Schema.NullOr(StoredStateSchema), Schema.NullOr(Schema.DateFromMillis)]),
);

export interface LiveActivityState {
  readonly startedAt: Date | null;
  readonly sentAt: Date | null;
  readonly sentState: string | null;
  readonly refreshDueAt: Date | null;
  readonly widgetSentAt: Date | null;
  readonly widgetSentState: string | null;
}

const UNBOOKED_START = `
local started = redis.call("HGET", KEYS[1], "startedAt")
local due = redis.call("ZSCORE", KEYS[2], ARGV[1])
local unbookedStart = started and due and tonumber(started) == tonumber(due)
`;

const ACTIVITY_AS_READ = (read: string) => `
local held = redis.call("HGET", KEYS[1], "activity")
if ${read} ~= "any" and held and held ~= ${read} then return 0 end
`;

const START_SCRIPT = `${UNBOOKED_START}${ACTIVITY_AS_READ("ARGV[3]")}
if (started or "") ~= ARGV[2] then return 0 end
if unbookedStart then redis.call("ZREM", KEYS[2], ARGV[1]) end
redis.call("HSET", KEYS[1], "startedAt", ARGV[4])
redis.call("HDEL", KEYS[1], "sentState", "activity")
redis.call("ZADD", KEYS[2], "NX", ARGV[4], ARGV[1])
redis.call("EXPIRE", KEYS[1], ARGV[5])
return 1
`;

const JOIN_SCRIPT = `
local held = redis.call("HGET", KEYS[1], "activity")
if held and held ~= ARGV[3] then redis.call("HDEL", KEYS[1], "sentState") end
redis.call("HSETNX", KEYS[1], "startedAt", ARGV[2])
redis.call("HSET", KEYS[1], "activity", ARGV[3])
redis.call("ZADD", KEYS[2], "NX", redis.call("HGET", KEYS[1], "startedAt"), ARGV[1])
redis.call("EXPIRE", KEYS[1], ARGV[4])
return 1
`;

const CLEAR_SCRIPT = `${UNBOOKED_START}${ACTIVITY_AS_READ("ARGV[3]")}
if ARGV[2] ~= "any" and (started or "") ~= ARGV[2] then return 0 end
if unbookedStart then redis.call("ZREM", KEYS[2], ARGV[1]) end
redis.call("HDEL", KEYS[1], "startedAt", "sentState", "activity")
return 1
`;

const PUSHED_SCRIPT = `${ACTIVITY_AS_READ("ARGV[3]")}
if redis.call("HGET", KEYS[1], "startedAt") ~= ARGV[2] then return 0 end
redis.call("HSET", KEYS[1], "sentAt", ARGV[4], "sentState", ARGV[5])
redis.call("EXPIRE", KEYS[1], ARGV[6])
return 1
`;

const BOOK_SCRIPT = `${UNBOOKED_START}
if unbookedStart then due = false end
if tonumber(due) ~= tonumber(ARGV[2]) then return 0 end
if ARGV[3] == "" then
  if not unbookedStart then redis.call("ZREM", KEYS[2], ARGV[1]) end
else
  redis.call("ZADD", KEYS[2], ARGV[3], ARGV[1])
end
return 1
`;

const keptSeconds = String(Duration.toSeconds(LIVE_ACTIVITY_STATE_KEPT));

const millis = (at: Date | null) => (at === null ? "" : String(at.getTime()));

const ANY = "any";

const activityOf = (token: string | null | undefined) => {
  if (token === undefined) return ANY;

  return token === null ? "" : createHash("sha256").update(token).digest("hex");
};

const asJsonText = (state: string) => JSON.stringify(state);

const ran = (script: string, phone: OwnedPhone, args: string[]): StateEffect<boolean> =>
  Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) =>
        client
          .createScript<number>(script)
          .exec([stateKey(phone), DUE_KEY], [dueMember(phone), ...args]),
      ),
      (answer) => answer === 1,
    ),
  );

export function readLiveActivityState(phone: OwnedPhone): StateEffect<LiveActivityState | null> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;

    const [stored, score] = yield* Effect.flatMap(
      use((client) =>
        client.multi().hgetall(stateKey(phone)).zscore(DUE_KEY, dueMember(phone)).exec(),
      ),
      decodeStored,
    );

    if (stored === null && score === null) return null;
    const startedAt = stored?.startedAt ?? null;

    return {
      startedAt,
      sentAt: stored?.sentAt ?? null,
      sentState: stored?.sentState ?? null,
      refreshDueAt: score?.getTime() === startedAt?.getTime() ? null : score,
      widgetSentAt: stored?.widgetSentAt ?? null,
      widgetSentState: stored?.widgetSentState ?? null,
    };
  });
}

export interface ActivityStanding {
  readonly startedAt: Date | null;
  readonly activityToken: string | null;
}

export function claimStart(
  phone: OwnedPhone,
  { read, now }: { readonly read: ActivityStanding; readonly now: Date },
): StateEffect<boolean> {
  return ran(START_SCRIPT, phone, [
    millis(read.startedAt),
    activityOf(read.activityToken),
    millis(now),
    keptSeconds,
  ]);
}

export function joinStart(
  phone: OwnedPhone,
  { now, activityToken }: { readonly now: Date; readonly activityToken: string },
): StateEffect<void> {
  return Effect.asVoid(
    ran(JOIN_SCRIPT, phone, [millis(now), activityOf(activityToken), keptSeconds]),
  );
}

export function clearStart(phone: OwnedPhone, activityToken?: string): StateEffect<void> {
  return Effect.asVoid(ran(CLEAR_SCRIPT, phone, [ANY, activityOf(activityToken)]));
}

export function clearStartAsRead(phone: OwnedPhone, read: ActivityStanding): StateEffect<boolean> {
  return ran(CLEAR_SCRIPT, phone, [millis(read.startedAt), activityOf(read.activityToken)]);
}

export function keepPushed(
  phone: OwnedPhone,
  push: {
    readonly startedAt: Date;
    readonly activityToken?: string;
    readonly sentAt: Date;
    readonly sentState: string;
  },
): StateEffect<void> {
  return Effect.asVoid(
    ran(PUSHED_SCRIPT, phone, [
      millis(push.startedAt),
      activityOf(push.activityToken),
      millis(push.sentAt),
      asJsonText(push.sentState),
      keptSeconds,
    ]),
  );
}

export function keepWidgetPushed(
  phone: OwnedPhone,
  push: { readonly sentAt: Date; readonly sentState: string },
): StateEffect<void> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(
      use((client) =>
        client
          .multi()
          .hset(stateKey(phone), {
            widgetSentAt: push.sentAt.getTime(),
            widgetSentState: asJsonText(push.sentState),
          })
          .expire(stateKey(phone), Duration.toSeconds(LIVE_ACTIVITY_STATE_KEPT))
          .exec(),
      ),
    ),
  );
}

export function forgetWidgetPushed(phone: OwnedPhone): StateEffect<void> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(use((client) => client.hdel(stateKey(phone), "widgetSentAt", "widgetSentState"))),
  );
}

export function bookRefresh(
  phone: OwnedPhone,
  { read, dueAt }: { readonly read: Date | null; readonly dueAt: Date | null },
): StateEffect<boolean> {
  return ran(BOOK_SCRIPT, phone, [millis(read), millis(dueAt)]);
}

export function pullRefresh(phones: readonly OwnedPhone[], dueAt: Date): StateEffect<boolean> {
  const [first, ...rest] = phones.map((phone) => ({
    score: dueAt.getTime(),
    member: dueMember(phone),
  }));

  if (first === undefined) return Effect.succeed(false);

  return Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) => client.zadd(DUE_KEY, { lt: true, ch: true }, first, ...rest)),
      (moved) => moved !== null && moved > 0,
    ),
  );
}

const decodeDue = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Union([Schema.String, Schema.Number])),
);

export function listDuePhones(before: Date, limit: number): StateEffect<readonly DuePhone[]> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;

    const found = yield* Effect.flatMap(
      use((client) =>
        client.zrange(DUE_KEY, "-inf", before.getTime(), {
          byScore: true,
          withScores: true,
          offset: 0,
          count: limit,
        }),
      ),
      decodeDue,
    );

    return found.flatMap((member, index) =>
      index % 2 === 0
        ? [{ ...phoneOfMember(String(member)), dueAt: new Date(Number(found[index + 1])) }]
        : [],
    );
  });
}

function forgetState(phones: readonly OwnedPhone[]): StateEffect<void> {
  if (phones.length === 0) return Effect.void;

  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(
      use((client) =>
        client
          .multi()
          .del(...phones.map(stateKey))
          .zrem(DUE_KEY, ...phones.map(dueMember))
          .exec(),
      ),
    ),
  );
}

export function forgetPhones(
  phones: readonly OwnedPhone[],
): Effect.Effect<void, never, DatabaseServices> {
  return forgetState(phones).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a deleted phone's live activity was not forgotten: ${failure._tag}`),
    ),
  );
}
