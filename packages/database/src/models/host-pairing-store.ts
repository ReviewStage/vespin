import {
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  type DeviceArch,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import { HOST_PAIRING_POLL_STATUS } from "@repo/features/host-wire";
import { Ratelimit } from "@upstash/ratelimit";
import { and, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { device } from "../schemas/device.js";

type PairingEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const HOST_PAIRING = {
  LIFETIME: Duration.minutes(10),
  COLLECT_GRACE: Duration.minutes(1),
  POLL_INTERVAL: Duration.seconds(5),
  POLL_FLOOR: Duration.seconds(4),
  MISS_LIMIT: 10,
  MISS_WINDOW: Duration.minutes(15),
  CLEAR_BATCH: 100,
} as const;

export interface HostPairingOpening {
  readonly pollSecretHash: string;
  readonly userCode: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly arch: DeviceArch;
  readonly version: string;
  readonly ip: string | null;
}

export type HostPairingPolled =
  | { readonly status: typeof HOST_PAIRING_POLL_STATUS.PENDING }
  | { readonly status: typeof HOST_PAIRING_POLL_STATUS.SLOW_DOWN }
  | { readonly status: typeof HOST_PAIRING_POLL_STATUS.DENIED }
  | { readonly status: typeof HOST_PAIRING_POLL_STATUS.EXPIRED }
  | {
      readonly status: typeof HOST_PAIRING_POLL_STATUS.APPROVED;
      readonly deviceId: string;
      readonly userId: string;
    };

export const HOST_PAIRING_GUESS = {
  FOUND: "found",
  MISSED: "missed",
  HELD: "held",
} as const;

export type HostPairingGuessed<A> =
  | { readonly guess: typeof HOST_PAIRING_GUESS.FOUND; readonly found: A }
  | { readonly guess: typeof HOST_PAIRING_GUESS.MISSED }
  | { readonly guess: typeof HOST_PAIRING_GUESS.HELD; readonly heldUntil: Date };

const BoxSchema = Schema.Struct({
  name: Schema.String,
  platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
  arch: Schema.Literals(Object.values(DEVICE_ARCH)),
  version: Schema.String,
  ip: Schema.NullOr(Schema.String),
});

const SettledSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal(HOST_PAIRING_POLL_STATUS.DENIED) }),
  Schema.Struct({
    status: Schema.Literal(HOST_PAIRING_POLL_STATUS.APPROVED),
    deviceId: Schema.String,
    userId: Schema.String,
  }),
]);

type Settled = typeof SettledSchema.Type;

const SessionSchema = Schema.Struct({
  box: BoxSchema,
  settled: Schema.optionalKey(SettledSchema),
  expiresAt: Schema.DateFromMillis,
});

const CodeSchema = Schema.Struct({ pollSecretHash: Schema.String });

const POLLED_TOO_SOON = 0;

const PolledSchema = Schema.Union([
  Schema.Null,
  Schema.Literal(POLLED_TOO_SOON),
  Schema.Tuple([Schema.NullOr(SettledSchema), Schema.DateFromMillis]),
]);

export type HostPairingPending = Omit<typeof BoxSchema.Type, "version"> & {
  readonly expiresAt: Date;
};

const sessionKey = (pollSecretHash: string) => `host-pairing:session:${pollSecretHash}`;

const codeKey = (userCode: string) => `host-pairing:code:${userCode}`;

const POLL_SCRIPT = `
if redis.call("EXISTS", KEYS[1]) == 0 then return false end
local polledAt = redis.call("HGET", KEYS[1], "polledAt")
if polledAt and tonumber(polledAt) > tonumber(ARGV[2]) then return ${POLLED_TOO_SOON} end
redis.call("HSET", KEYS[1], "polledAt", ARGV[1])
return redis.call("HMGET", KEYS[1], "settled", "expiresAt")
`;

const SETTLE_SCRIPT = `
local expiresAt = redis.call("HGET", KEYS[1], "expiresAt")
if not expiresAt or tonumber(expiresAt) <= tonumber(ARGV[1]) then return 0 end
if redis.call("HSETNX", KEYS[1], "settled", ARGV[2]) == 0 then return 0 end
redis.call("HSET", KEYS[1], "expiresAt", ARGV[3])
redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[3]) - tonumber(ARGV[1]))
return 1
`;

const openSession = (
  { pollSecretHash, userCode, ...box }: HostPairingOpening,
  expiresAt: Date,
): PairingEffect<boolean> =>
  Effect.gen(function* () {
    const { use } = yield* Redis;
    const px = Duration.toMillis(HOST_PAIRING.LIFETIME);
    const session = sessionKey(pollSecretHash);

    const [shown] = yield* use((client) =>
      client
        .multi()
        .set(codeKey(userCode), { pollSecretHash }, { nx: true, px })
        .hset(session, { box, expiresAt: expiresAt.getTime() })
        .pexpire(session, px)
        .exec(),
    );

    return shown !== null;
  });

const polledSession = (
  pollSecretHash: string,
  now: Date,
): PairingEffect<typeof PolledSchema.Type> =>
  Effect.gen(function* () {
    const { use } = yield* Redis;
    const floor = now.getTime() - Duration.toMillis(HOST_PAIRING.POLL_FLOOR);

    const polled = yield* use((client) =>
      client
        .createScript(POLL_SCRIPT)
        .exec([sessionKey(pollSecretHash)], [String(now.getTime()), String(floor)]),
    );

    return yield* Schema.decodeUnknownEffect(PolledSchema)(polled);
  });

const pendingSession = (userCode: string, now: Date) =>
  Effect.gen(function* () {
    const { use } = yield* Redis;

    const code = yield* Schema.decodeUnknownEffect(Schema.NullOr(CodeSchema))(
      yield* use((client) => client.get(codeKey(userCode))),
    );

    if (code === null) return Option.none();
    const { pollSecretHash } = code;

    const session = yield* Schema.decodeUnknownEffect(Schema.NullOr(SessionSchema))(
      yield* use((client) => client.hgetall(sessionKey(pollSecretHash))),
    );

    if (session === null || session.settled !== undefined || session.expiresAt <= now) {
      return Option.none();
    }

    return Option.some({ pollSecretHash, box: session.box, expiresAt: session.expiresAt });
  });

const settleSession = (
  pollSecretHash: string,
  settled: Settled,
  expiresAt: Date,
  now: Date,
): PairingEffect<boolean> =>
  Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) =>
        client
          .createScript<number>(SETTLE_SCRIPT)
          .exec(
            [sessionKey(pollSecretHash)],
            [String(now.getTime()), JSON.stringify(settled), String(expiresAt.getTime())],
          ),
      ),
      (answer) => answer === 1,
    ),
  );

const collectedSession = (pollSecretHash: string) =>
  Effect.flatMap(Redis, ({ use }) => use((client) => client.del(sessionKey(pollSecretHash)))).pipe(
    Effect.catch((failure) =>
      Effect.logWarning("a collected pairing stands until it expires", failure),
    ),
  );

const keyPairedHost = SqlSchema.findAll({
  Request: Schema.Struct({
    deviceId: Schema.String,
    userId: Schema.String,
    secretHash: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ deviceId, userId, secretHash, now }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ secretHash, pairingExpiresAt: null, lastSeenAt: now })
        .where(
          and(
            eq(device.id, deviceId),
            eq(device.userId, userId),
            gt(device.pairingExpiresAt, now),
            isNull(device.secretHash),
            isNull(device.removedAt),
          ),
        )
        .returning({ id: device.id }),
    ),
});

const insertPairedHost = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    arch: Schema.Literals(Object.values(DEVICE_ARCH)),
    version: Schema.String,
    pairingExpiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: ({ now, ...host }) =>
    Database.use((db) => db.insert(device).values({ ...host, lastSeenAt: now })),
});

const deletePairedHost = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, userId: Schema.String }),
  execute: ({ id, userId }) =>
    Database.use((db) =>
      db
        .delete(device)
        .where(and(eq(device.id, id), eq(device.userId, userId), isNull(device.secretHash))),
    ),
});

const deleteUncollected = SqlSchema.void({
  Request: Schema.Struct({ now: Schema.Date }),
  execute: ({ now }) =>
    Database.use((db) =>
      db.delete(device).where(
        inArray(
          device.id,
          queryBuilder
            .select({ id: device.id })
            .from(device)
            .where(
              and(
                lte(device.pairingExpiresAt, now),
                isNull(device.secretHash),
                isNull(device.home),
              ),
            )
            .limit(HOST_PAIRING.CLEAR_BATCH)
            .for("update", { skipLocked: true }),
        ),
      ),
    ),
});

const guessLimiter = Effect.map(Redis, (redis) =>
  redis.rateLimiter({
    prefix: "host-pairing-guess",
    limiter: Ratelimit.fixedWindow(
      HOST_PAIRING.MISS_LIMIT,
      `${Duration.toMillis(HOST_PAIRING.MISS_WINDOW)} ms`,
    ),
    ephemeralCache: false,
  }),
);

function guessed<A>(
  userId: string,
  attempt: (now: Date) => PairingEffect<Option.Option<A>>,
): PairingEffect<HostPairingGuessed<A>> {
  return Effect.gen(function* () {
    const limiter = yield* guessLimiter;
    const { success, reset } = yield* limiter.limit(userId);

    if (!success) return { guess: HOST_PAIRING_GUESS.HELD, heldUntil: new Date(reset) } as const;
    const found = yield* Effect.flatMap(DateTime.nowAsDate, attempt);

    if (Option.isNone(found)) return { guess: HOST_PAIRING_GUESS.MISSED } as const;
    yield* Effect.ignore(limiter.limit(userId, { rate: -1 }), { log: "Warn" });

    return { guess: HOST_PAIRING_GUESS.FOUND, found: found.value } as const;
  });
}

export function openHostPairing(opening: HostPairingOpening): PairingEffect<Option.Option<Date>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    yield* deleteUncollected({ now });
    const expiresAt = new Date(now.getTime() + Duration.toMillis(HOST_PAIRING.LIFETIME));

    return (yield* openSession(opening, expiresAt)) ? Option.some(expiresAt) : Option.none();
  });
}

export function pollHostPairing(
  pollSecretHash: string,
  secretHash: string,
): PairingEffect<HostPairingPolled> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const polled = yield* polledSession(pollSecretHash, now);

    if (polled === null) return { status: HOST_PAIRING_POLL_STATUS.EXPIRED } as const;

    if (polled === POLLED_TOO_SOON) return { status: HOST_PAIRING_POLL_STATUS.SLOW_DOWN } as const;
    const [settled, expiresAt] = polled;

    if (expiresAt <= now) return { status: HOST_PAIRING_POLL_STATUS.EXPIRED } as const;

    if (settled === null) return { status: HOST_PAIRING_POLL_STATUS.PENDING } as const;

    if (settled.status === HOST_PAIRING_POLL_STATUS.DENIED) return settled;
    const { deviceId, userId } = settled;
    const keyed = yield* keyPairedHost({ deviceId, userId, secretHash, now });
    yield* collectedSession(pollSecretHash);

    return keyed.length === 0 ? ({ status: HOST_PAIRING_POLL_STATUS.DENIED } as const) : settled;
  });
}

export function readHostPairing(
  db: MemberDatabase,
  userCode: string,
): PairingEffect<HostPairingGuessed<HostPairingPending>> {
  return guessed(db.userId, (now) =>
    Effect.map(
      pendingSession(userCode, now),
      Option.map(({ box: { name, platform, arch, ip }, expiresAt }) => ({
        name,
        platform,
        arch,
        ip,
        expiresAt,
      })),
    ),
  );
}

export function approveHostPairing(
  db: MemberDatabase,
  userCode: string,
  deviceId: string,
): PairingEffect<HostPairingGuessed<string>> {
  const { userId } = db;

  return guessed(userId, (now) =>
    Effect.gen(function* () {
      const pending = yield* pendingSession(userCode, now);

      if (Option.isNone(pending)) return Option.none();

      const { pollSecretHash, box, expiresAt } = pending.value;
      const { name, platform, arch, version } = box;

      const collectBy = now.getTime() + Duration.toMillis(HOST_PAIRING.COLLECT_GRACE);
      const pairingExpiresAt = new Date(Math.max(expiresAt.getTime(), collectBy));
      const approved = { status: HOST_PAIRING_POLL_STATUS.APPROVED, deviceId, userId } as const;

      yield* insertPairedHost({
        id: deviceId,
        userId,
        name,
        platform,
        arch,
        version,
        pairingExpiresAt,
        now,
      });

      if (yield* settleSession(pollSecretHash, approved, pairingExpiresAt, now)) {
        return Option.some(deviceId);
      }

      yield* deletePairedHost({ id: deviceId, userId });

      return Option.none();
    }),
  );
}

export function denyHostPairing(
  db: MemberDatabase,
  userCode: string,
): PairingEffect<HostPairingGuessed<true>> {
  return guessed(db.userId, (now) =>
    Effect.gen(function* () {
      const pending = yield* pendingSession(userCode, now);

      if (Option.isNone(pending)) return Option.none();
      const { pollSecretHash, expiresAt } = pending.value;
      const denied = { status: HOST_PAIRING_POLL_STATUS.DENIED } as const;

      return (yield* settleSession(pollSecretHash, denied, expiresAt, now))
        ? Option.some(true as const)
        : Option.none();
    }),
  );
}
