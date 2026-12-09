import { and, eq, inArray, lt, notInArray, or, sql } from "drizzle-orm";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  AGENT_SANDBOX_BEAT_KIND,
  type AgentSandboxBeatKind,
  agentSandboxBeatTable,
  agentSandboxTable,
  agentSandboxTerminalTable,
} from "../schemas/agent-sandbox.js";

const BEAT_EVERY = Duration.minutes(1);

const AGENT_SANDBOX_HOLD = {
  BEAT_EVERY,
  FRESH: Duration.times(BEAT_EVERY, 2),
  CHAT_FRESH: Duration.times(BEAT_EVERY, 3),
} as const;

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

const freshFor = (kind: AgentSandboxBeatKind) =>
  kind === AGENT_SANDBOX_BEAT_KIND.CHAT ? AGENT_SANDBOX_HOLD.CHAT_FRESH : AGENT_SANDBOX_HOLD.FRESH;

function freshBeat(at: Date, kind: AgentSandboxBeatKind) {
  const fresh = before(at, freshFor(kind)).toISOString();

  return sql`(${agentSandboxBeatTable.kind} = ${kind} and ${agentSandboxBeatTable.beatAt} > ${fresh}::timestamptz)`;
}

function heldAt(at: Date, beats: readonly AgentSandboxBeatKind[] = EVERY_BEAT) {
  const fresh = sql.join(
    beats.map((kind) => freshBeat(at, kind)),
    sql` or `,
  );

  return or(
    sql`exists (select 1 from ${agentSandboxTerminalTable} where ${agentSandboxTerminalTable.sandboxName} = ${agentSandboxTable.sandboxName})`,
    beats.length === 0
      ? undefined
      : sql`exists (select 1 from ${agentSandboxBeatTable} where ${agentSandboxBeatTable.sandboxName} = ${agentSandboxTable.sandboxName} and (${fresh}))`,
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

const findBeats = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: Schema.Struct({ ...BeatSchema.fields, beatAt: Schema.Date }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxBeatTable.sandboxName,
          kind: agentSandboxBeatTable.kind,
          holder: agentSandboxBeatTable.holder,
          beatAt: agentSandboxBeatTable.beatAt,
        })
        .from(agentSandboxBeatTable)
        .where(eq(agentSandboxBeatTable.sandboxName, sandboxName)),
    ),
});

export interface StoredAgentSandboxBeat extends AgentSandboxBeat {
  readonly beatAt: Date;
}

export function agentSandboxBeatsOf(
  sandboxName: string,
): HoldEffect<readonly StoredAgentSandboxBeat[]> {
  return findBeats({ sandboxName });
}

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
      writtenBefore: before(at, AGENT_SANDBOX_HOLD.BEAT_EVERY),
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
