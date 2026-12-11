import { and, eq, inArray, lt, notInArray, or, sql } from "drizzle-orm";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  AGENT_SANDBOX_BEAT_KIND,
  AGENT_SANDBOX_STATE,
  type AgentSandboxBeatKind,
  agentSandboxBeatTable,
  agentSandboxTable,
  agentSandboxTerminalTable,
} from "../schemas/agent-sandbox.js";

const BEAT_EVERY = Duration.minutes(1);

const AGENT_SANDBOX_HOLD = {
  WRITE_AFTER: Duration.subtract(BEAT_EVERY, Duration.seconds(15)),
  FRESH: Duration.times(BEAT_EVERY, 2),
} as const;

export const AGENT_SANDBOX_HOLD_KIND = {
  TERMINAL: "terminal",
  ...AGENT_SANDBOX_BEAT_KIND,
} as const;

export type AgentSandboxHoldKind =
  (typeof AGENT_SANDBOX_HOLD_KIND)[keyof typeof AGENT_SANDBOX_HOLD_KIND];

type HoldEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface AgentSandboxBeat {
  readonly kind: AgentSandboxBeatKind;
  readonly holder: string;
}

const BeatSchema = Schema.Struct({
  sandboxName: Schema.String,
  kind: Schema.Literals(Object.values(AGENT_SANDBOX_BEAT_KIND)),
  holder: Schema.String,
});

const before = (at: Date, bound: Duration.Duration) =>
  new Date(at.getTime() - Duration.toMillis(bound));

const upsertBeat = SqlSchema.findAll({
  Request: Schema.Struct({ ...BeatSchema.fields, at: Schema.Date, writtenBefore: Schema.Date }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName, kind, holder, at, writtenBefore }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxBeatTable)
        .select(
          db
            .select({
              sandboxName: agentSandboxTable.sandboxName,
              kind: sql<AgentSandboxBeatKind>`${kind}`.as("kind"),
              holder: sql<string>`${holder}`.as("holder"),
              beatAt: sql<Date>`${at.toISOString()}::timestamptz`.as("beat_at"),
            })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, sandboxName)),
        )
        .onConflictDoUpdate({
          target: [
            agentSandboxBeatTable.sandboxName,
            agentSandboxBeatTable.kind,
            agentSandboxBeatTable.holder,
          ],
          set: { beatAt: at },
          setWhere: sql`${agentSandboxBeatTable.beatAt} <= ${writtenBefore.toISOString()}::timestamptz`,
        })
        .returning({ sandboxName: agentSandboxBeatTable.sandboxName }),
    ),
});

const deleteBeats = SqlSchema.void({
  Request: Schema.Struct({
    sandboxName: Schema.String,
    beat: Schema.optional(Schema.Struct({ kind: BeatSchema.fields.kind, holder: Schema.String })),
  }),
  execute: ({ sandboxName, beat }) =>
    Database.use((db) =>
      db
        .delete(agentSandboxBeatTable)
        .where(
          and(
            eq(agentSandboxBeatTable.sandboxName, sandboxName),
            beat === undefined ? undefined : eq(agentSandboxBeatTable.kind, beat.kind),
            beat === undefined ? undefined : eq(agentSandboxBeatTable.holder, beat.holder),
          ),
        ),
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
  AGENT_SANDBOX_BEAT_KIND.FORWARD,
  AGENT_SANDBOX_BEAT_KIND.VIEW,
  AGENT_SANDBOX_BEAT_KIND.COPY,
];

function heldAt(at: Date, beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT) {
  const fresh = before(at, AGENT_SANDBOX_HOLD.FRESH).toISOString();

  return or(
    sql`exists (select 1 from ${agentSandboxTerminalTable} where ${agentSandboxTerminalTable.sandboxName} = ${agentSandboxTable.sandboxName})`,
    beats.length === 0
      ? undefined
      : sql`exists (select 1 from ${agentSandboxBeatTable} where ${agentSandboxBeatTable.sandboxName} = ${agentSandboxTable.sandboxName} and ${inArray(agentSandboxBeatTable.kind, [...beats])} and ${agentSandboxBeatTable.beatAt} > ${fresh}::timestamptz)`,
  );
}

const findHeld = SqlSchema.findAll({
  Request: Schema.Struct({
    sandboxName: Schema.String,
    at: Schema.Date,
    beats: Schema.Array(Schema.Literals(Object.values(AGENT_SANDBOX_BEAT_KIND))),
  }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName, at, beats }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName })
        .from(agentSandboxTable)
        .where(and(eq(agentSandboxTable.sandboxName, sandboxName), heldAt(at, beats))),
    ),
});

const findTerminalHeld = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTerminalTable.sandboxName })
        .from(agentSandboxTerminalTable)
        .where(eq(agentSandboxTerminalTable.sandboxName, sandboxName))
        .limit(1),
    ),
});

const findFreshBeatKinds = SqlSchema.findAll({
  Request: Schema.Struct({
    sandboxName: Schema.String,
    at: Schema.Date,
    beats: Schema.Array(BeatSchema.fields.kind),
  }),
  Result: Schema.Struct({ kind: BeatSchema.fields.kind }),
  execute: ({ sandboxName, at, beats }) =>
    Database.use((db) =>
      db
        .selectDistinct({ kind: agentSandboxBeatTable.kind })
        .from(agentSandboxBeatTable)
        .where(
          and(
            eq(agentSandboxBeatTable.sandboxName, sandboxName),
            inArray(agentSandboxBeatTable.kind, [...beats]),
            sql`${agentSandboxBeatTable.beatAt} > ${before(at, AGENT_SANDBOX_HOLD.FRESH).toISOString()}::timestamptz`,
          ),
        ),
    ),
});

const findHeldLive = SqlSchema.findAll({
  Request: Schema.Struct({ at: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ at, limit }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName })
        .from(agentSandboxTable)
        .where(and(eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE), heldAt(at)))
        .orderBy(sql`random()`)
        .limit(limit),
    ),
});

export function recordAgentSandboxBeat(
  sandboxName: string,
  beat: AgentSandboxBeat,
  at: Date,
): HoldEffect<boolean> {
  return Effect.map(
    upsertBeat({
      sandboxName,
      ...beat,
      at,
      writtenBefore: before(at, AGENT_SANDBOX_HOLD.WRITE_AFTER),
    }),
    (rows) => rows.length > 0,
  );
}

export function releaseAgentSandboxBeat(
  sandboxName: string,
  beat: AgentSandboxBeat,
): HoldEffect<void> {
  return deleteBeats({ sandboxName, beat });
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
  return deleteTerminals({ sandboxName, ended: [terminalId] });
}

export function keepAgentSandboxTerminals(
  sandboxName: string,
  terminalIds: ReadonlyArray<string>,
  listedAt: Date,
): HoldEffect<void> {
  return deleteTerminals({ sandboxName, kept: terminalIds, openedBefore: listedAt });
}

export function forgetAgentSandboxHolds(sandboxName: string): HoldEffect<void> {
  return Effect.andThen(deleteTerminals({ sandboxName }), deleteBeats({ sandboxName }));
}

export function agentSandboxHeld(
  sandboxName: string,
  now: Date,
  beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT,
): HoldEffect<boolean> {
  return Effect.map(findHeld({ sandboxName, at: now, beats }), (rows) => rows.length > 0);
}

export function agentSandboxHolds(
  sandboxName: string,
  now: Date,
  beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT,
): HoldEffect<readonly AgentSandboxHoldKind[]> {
  return Effect.gen(function* () {
    const terminal = yield* findTerminalHeld({ sandboxName });

    const fresh =
      beats.length === 0 ? [] : yield* findFreshBeatKinds({ sandboxName, at: now, beats });

    return [
      ...(terminal.length === 0 ? [] : [AGENT_SANDBOX_HOLD_KIND.TERMINAL]),
      ...beats.filter((kind) => fresh.some((row) => row.kind === kind)),
    ];
  });
}

export function heldAgentSandboxes(now: Date, limit: number): HoldEffect<readonly string[]> {
  return Effect.map(findHeldLive({ at: now, limit }), (rows) => rows.map((row) => row.sandboxName));
}
