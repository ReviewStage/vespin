import { and, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import {
  AGENT_SANDBOX_BEAT_KIND,
  AGENT_SANDBOX_STATE,
  type AgentSandboxBeatKind,
  agentSandboxTable,
  agentSandboxTerminalTable,
} from "../schemas/agent-sandbox.js";

const BEAT_EVERY = Duration.minutes(1);

const AGENT_SANDBOX_HOLD = {
  WRITE_AFTER: Duration.subtract(BEAT_EVERY, Duration.seconds(15)),
  FRESH: Duration.times(BEAT_EVERY, 2),
} as const;

type HoldEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface AgentSandboxBeat {
  readonly kind: AgentSandboxBeatKind;
  readonly holder: string;
}

export interface StoredAgentSandboxBeat extends AgentSandboxBeat {
  readonly beatAt: Date;
}

const BeatSchema = Schema.Struct({
  kind: Schema.Literals(Object.values(AGENT_SANDBOX_BEAT_KIND)),
  holder: Schema.String,
  beatAt: Schema.DateFromMillis,
});

const encodeBeat = Schema.encodeEffect(BeatSchema);

const decodeBeats = Schema.decodeUnknownEffect(Schema.Array(BeatSchema));

const BEATING_KEY = "agent-sandboxes-beating";

const beatsKey = (sandboxName: string) => `agent-sandbox-beats:${sandboxName}`;

const beatField = ({ kind, holder }: AgentSandboxBeat) => `${kind}:${holder}`;

const before = (at: Date, bound: Duration.Duration) =>
  new Date(at.getTime() - Duration.toMillis(bound));

const findSandbox = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName })
        .from(agentSandboxTable)
        .where(eq(agentSandboxTable.sandboxName, sandboxName)),
    ),
});

const insertTerminal = SqlSchema.void({
  Request: Schema.Struct({
    sandboxName: Schema.String,
    terminalId: Schema.String,
    at: Schema.Date,
  }),
  execute: ({ sandboxName, terminalId, at }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxTerminalTable)
        .select(
          db
            .select({
              sandboxName: agentSandboxTable.sandboxName,
              terminalId: sql<string>`${terminalId}`.as("terminal_id"),
              openedAt: sql<Date>`${at.toISOString()}::timestamptz`.as("opened_at"),
            })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, sandboxName)),
        )
        .onConflictDoUpdate({
          target: [agentSandboxTerminalTable.sandboxName, agentSandboxTerminalTable.terminalId],
          set: { openedAt: at },
        }),
    ),
});

const deleteTerminals = SqlSchema.void({
  Request: Schema.Struct({
    sandboxName: Schema.String,
    ended: Schema.optional(Schema.Array(Schema.String)),
    kept: Schema.optional(Schema.Array(Schema.String)),
    openedBefore: Schema.optional(Schema.Date),
  }),
  execute: ({ sandboxName, ended, kept, openedBefore }) =>
    Database.use((db) =>
      db
        .delete(agentSandboxTerminalTable)
        .where(
          and(
            eq(agentSandboxTerminalTable.sandboxName, sandboxName),
            ended === undefined
              ? undefined
              : inArray(agentSandboxTerminalTable.terminalId, [...ended]),
            kept === undefined || kept.length === 0
              ? undefined
              : notInArray(agentSandboxTerminalTable.terminalId, [...kept]),
            openedBefore === undefined
              ? undefined
              : lt(agentSandboxTerminalTable.openedAt, openedBefore),
          ),
        ),
    ),
});

const EVERY_BEAT: readonly AgentSandboxBeatKind[] = Object.values(AGENT_SANDBOX_BEAT_KIND);

export const WORK_BEATS: readonly AgentSandboxBeatKind[] = [
  AGENT_SANDBOX_BEAT_KIND.TERMINAL,
  AGENT_SANDBOX_BEAT_KIND.FORWARD,
  AGENT_SANDBOX_BEAT_KIND.VIEW,
  AGENT_SANDBOX_BEAT_KIND.COPY,
];

const freshBeats = (
  sandboxName: string,
  at: Date,
  beats: readonly AgentSandboxBeatKind[],
): HoldEffect<readonly StoredAgentSandboxBeat[]> =>
  Effect.map(agentSandboxBeatsOf(sandboxName), (stored) =>
    stored.filter(
      ({ kind, beatAt }) => beats.includes(kind) && beatAt > before(at, AGENT_SANDBOX_HOLD.FRESH),
    ),
  );

const beatingSandboxNames = (now: Date) =>
  Effect.flatMap(Redis, ({ use }) =>
    use((client) =>
      client.zrange<string[]>(
        BEATING_KEY,
        `(${before(now, AGENT_SANDBOX_HOLD.FRESH).getTime()}`,
        "+inf",
        { byScore: true },
      ),
    ),
  );

const findLive = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxNames: Schema.Array(Schema.String), limit: Schema.Int }),
  Result: Schema.Struct({ sandboxName: Schema.String, agentId: Schema.String }),
  execute: ({ sandboxNames, limit }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName, agentId: agentSandboxTable.agentId })
        .from(agentSandboxTable)
        .where(
          and(
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            inArray(agentSandboxTable.sandboxName, [...sandboxNames]),
          ),
        )
        .orderBy(sql`random()`)
        .limit(limit),
    ),
});

export function agentSandboxBeatsOf(
  sandboxName: string,
): HoldEffect<readonly StoredAgentSandboxBeat[]> {
  return Effect.gen(function* () {
    const redis = yield* Redis;

    return yield* decodeBeats(yield* redis.use((client) => client.hvals(beatsKey(sandboxName))));
  });
}

export function recordAgentSandboxBeat(
  sandboxName: string,
  beat: AgentSandboxBeat,
  at: Date,
): HoldEffect<boolean> {
  return Effect.gen(function* () {
    const stored = yield* agentSandboxBeatsOf(sandboxName);
    const last = stored.find((each) => beatField(each) === beatField(beat));

    if (last !== undefined && last.beatAt > before(at, AGENT_SANDBOX_HOLD.WRITE_AFTER)) {
      return false;
    }

    if ((yield* findSandbox({ sandboxName })).length === 0) return false;

    const redis = yield* Redis;
    const written = yield* encodeBeat({ ...beat, beatAt: at });

    yield* redis.use((client) =>
      client
        .multi()
        .hsetex(
          beatsKey(sandboxName),
          { expiration: { px: Duration.toMillis(AGENT_SANDBOX_HOLD.FRESH) } },
          { [beatField(beat)]: written },
        )
        .zadd(BEATING_KEY, { score: at.getTime(), member: sandboxName })
        .zremrangebyscore(BEATING_KEY, "-inf", before(at, AGENT_SANDBOX_HOLD.FRESH).getTime())
        .exec(),
    );

    return true;
  });
}

export function releaseAgentSandboxBeat(
  sandboxName: string,
  beat: AgentSandboxBeat,
): HoldEffect<void> {
  return Effect.gen(function* () {
    const redis = yield* Redis;
    yield* redis.use((client) => client.hdel(beatsKey(sandboxName), beatField(beat)));
  });
}

export function recordAgentSandboxTerminalOpened(
  sandboxName: string,
  terminalId: string,
  at: Date,
): HoldEffect<void> {
  return insertTerminal({ sandboxName, terminalId, at });
}

export function recordAgentSandboxTerminalEnded(
  sandboxName: string,
  terminalId: string,
): HoldEffect<void> {
  return Effect.andThen(
    deleteTerminals({ sandboxName, ended: [terminalId] }),
    releaseAgentSandboxBeat(sandboxName, {
      kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL,
      holder: terminalId,
    }),
  );
}

export function keepAgentSandboxTerminals(
  sandboxName: string,
  terminalIds: ReadonlyArray<string>,
  listedAt: Date,
): HoldEffect<void> {
  return deleteTerminals({ sandboxName, kept: terminalIds, openedBefore: listedAt });
}

export function forgetAgentSandboxTerminals(sandboxName: string): HoldEffect<void> {
  return deleteTerminals({ sandboxName });
}

export function forgetAgentSandboxBeats(sandboxNames: readonly string[]): HoldEffect<void> {
  return Effect.gen(function* () {
    if (sandboxNames.length === 0) return;
    const redis = yield* Redis;
    yield* redis.use((client) =>
      client
        .multi()
        .del(...sandboxNames.map(beatsKey))
        .zrem(BEATING_KEY, ...sandboxNames)
        .exec(),
    );
  }).pipe(
    Effect.catchTag("RedisFailure", (failure) =>
      Effect.logWarning(`released sandboxes' beats were left to expire: ${failure.message}`),
    ),
  );
}

export function agentSandboxHeld(
  sandboxName: string,
  now: Date,
  beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT,
): HoldEffect<boolean> {
  return Effect.map(freshBeats(sandboxName, now, beats), (fresh) => fresh.length > 0);
}

export function agentSandboxHolds(
  sandboxName: string,
  now: Date,
  beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT,
): HoldEffect<readonly AgentSandboxBeatKind[]> {
  return Effect.map(freshBeats(sandboxName, now, beats), (fresh) =>
    beats.filter((kind) => fresh.some((beat) => beat.kind === kind)),
  );
}

export function heldAgentSandboxes(
  now: Date,
  limit: number,
): HoldEffect<ReadonlyArray<{ readonly sandboxName: string; readonly agentId: string }>> {
  return Effect.gen(function* () {
    const sandboxNames = yield* beatingSandboxNames(now);

    return sandboxNames.length === 0 ? [] : yield* findLive({ sandboxNames, limit });
  });
}
