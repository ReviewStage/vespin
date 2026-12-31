import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { Duration, Effect, Option, Schema, type Scope } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { BASE_SNAPSHOT_STATE } from "../base-snapshot-vocabulary.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "../schemas/agent-sandbox.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";
import { baseSnapshotTable } from "../schemas/base-snapshot.js";
import { sandboxReleaseTombstoneTable } from "../schemas/sandbox-release-tombstone.js";
import { conversations } from "../schemas/storage.js";
import { workspaceSeedTable } from "../schemas/workspace-seed.js";
import { agentSandboxWritten, sandboxIdNamed } from "./sandboxes.js";
import {
  type SessionClaimBusy,
  type SessionClaimLost,
  withSessionClaim,
} from "./session-claims.js";

type SessionSandboxEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const SessionSandboxSchema = Schema.Struct({
  agentId: Schema.String,
  provider: Schema.String,
  namespace: Schema.String,
  instanceId: Schema.String,
  instanceDeletedAt: Schema.NullOr(Schema.Date),
  snapshotId: Schema.NullOr(Schema.String),
  snapshotAt: Schema.NullOr(Schema.Date),
  snapshotExpiresAt: Schema.NullOr(Schema.Date),
});

export type SessionSandbox = typeof SessionSandboxSchema.Type;

export interface SandboxHome {
  readonly provider: string;
  readonly namespace: string;
}

export interface SessionSandboxInstance extends SandboxHome {
  readonly instanceId: string;
}

export type SessionSnapshotRecord =
  | { readonly kept: false }
  | { readonly kept: true; readonly replaced: string | undefined };

export type SessionSnapshotTaken =
  | { readonly claimed: false }
  | ({ readonly claimed: true } & SessionSnapshotRecord);

export interface SessionSnapshotTaking {
  readonly sessionId: string;
  readonly source: string;
}

export interface SessionSnapshotTake extends SessionSnapshotTaking {
  readonly instanceId: string;
  readonly snapshotId: string;
  readonly at: Date;
  readonly expiresAt: Date | undefined;
}

export interface SessionSnapshot {
  readonly id: string;
  readonly at: Date;
  readonly expiresAt: Date | undefined;
}

export interface SessionSandboxAsk {
  readonly sessionId: string;
  readonly agentId: string;
  readonly recordedAt: Date;
}

const SESSION_SANDBOX_COLUMNS = {
  agentId: agentSessionSandboxTable.agentId,
  provider: agentSessionSandboxTable.provider,
  namespace: agentSessionSandboxTable.namespace,
  instanceId: agentSessionSandboxTable.instanceId,
  instanceDeletedAt: agentSessionSandboxTable.instanceDeletedAt,
  snapshotId: agentSessionSandboxTable.snapshotId,
  snapshotAt: agentSessionSandboxTable.snapshotAt,
  snapshotExpiresAt: agentSessionSandboxTable.snapshotExpiresAt,
};

const NOT_TAKING = {
  takingSince: null,
  takingSource: null,
  takingSnapshotId: null,
  takingKeepsSource: false,
} as const;

const INSTANCE_STANDING = { instanceDeletedAt: null } as const;

const RecordSchema = Schema.Struct({
  sessionId: Schema.String,
  agentId: Schema.String,
  provider: Schema.NonEmptyString,
  namespace: Schema.String,
  instanceId: Schema.String,
  recordedAt: Schema.Date,
});

const findSessionSandbox = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SessionSandboxSchema,
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select(SESSION_SANDBOX_COLUMNS)
        .from(agentSessionSandboxTable)
        .where(eq(agentSessionSandboxTable.sessionId, sessionId))
        .limit(1),
    ),
});

const findSessionAgent = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select({ agentId: agentTable.id })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(eq(conversations.runtimeSessionId, sessionId))
        .limit(1),
    ),
});

const findSessionSandboxes = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ sessionId: Schema.String, ...SessionSandboxSchema.fields }),
  execute: (sessionIds) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId, ...SESSION_SANDBOX_COLUMNS })
        .from(agentSessionSandboxTable)
        .where(inArray(agentSessionSandboxTable.sessionId, sessionIds)),
    ),
});

const markSourceMissed = SqlSchema.void({
  Request: Schema.Struct({ sessionId: Schema.String, at: Schema.Date }),
  execute: ({ sessionId, at }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ sourceMissedAt: at })
        .where(eq(agentSessionSandboxTable.sessionId, sessionId)),
    ),
});

const findSourceMissed = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            isNotNull(agentSessionSandboxTable.sourceMissedAt),
          ),
        )
        .limit(1),
    ),
});

const SessionReadiedSchema = Schema.Struct({
  sessionId: Schema.String,
  instanceId: Schema.String,
  running: Schema.NullOr(Schema.String),
  runner: Schema.NullOr(Schema.String),
});

const markReadied = SqlSchema.void({
  Request: SessionReadiedSchema,
  execute: ({ sessionId, instanceId, running, runner }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ readiedRunning: running, readiedRunner: runner })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        ),
    ),
});

const findReadied = SqlSchema.findOneOption({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    running: Schema.String,
  }),
  Result: Schema.Struct({ runner: Schema.String }),
  execute: ({ sessionId, instanceId, running }) =>
    Database.use((db) =>
      db
        .select({ runner: agentSessionSandboxTable.readiedRunner })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            eq(agentSessionSandboxTable.readiedRunning, running),
            isNotNull(agentSessionSandboxTable.readiedRunner),
          ),
        )
        .limit(1),
    ),
});

const markCheckedOut = SqlSchema.void({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    running: Schema.NullOr(Schema.String),
  }),
  execute: ({ sessionId, instanceId, running }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ checkoutRunning: running })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        ),
    ),
});

const findCheckedOut = SqlSchema.findOneOption({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    running: Schema.String,
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, instanceId, running }) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            eq(agentSessionSandboxTable.checkoutRunning, running),
          ),
        )
        .limit(1),
    ),
});

const SandboxHomeSchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
});

const findActiveUnmigratedSandboxNames = SqlSchema.findAll({
  Request: SandboxHomeSchema,
  Result: Schema.Struct({ name: Schema.String }),
  execute: ({ provider, namespace }) =>
    Database.use((db) =>
      union(
        db
          .select({ name: agentSessionSandboxTable.instanceId })
          .from(agentSessionSandboxTable)
          .innerJoin(agentTable, eq(agentTable.id, agentSessionSandboxTable.agentId))
          .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
          .leftJoin(
            agentSandboxTable,
            eq(agentSandboxTable.sandboxId, agentSessionSandboxTable.sandboxId),
          )
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              eq(agentSessionSandboxTable.namespace, namespace),
              isNull(agentSessionSandboxTable.snapshotId),
              eq(agentSessionSandboxTable.sessionId, conversations.runtimeSessionId),
              isNull(agentTable.archivedAt),
              isNull(agentSandboxTable.deletePendingSince),
            ),
          ),
        db
          .select({ name: agentSandboxTable.sandboxName })
          .from(agentSandboxTable)
          .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
          .where(
            and(
              isNotNull(agentSandboxTable.bootingSince),
              isNull(agentSandboxTable.deletePendingSince),
              isNull(agentTable.archivedAt),
            ),
          ),
      ),
    ),
});

const findReferencedDriveSandboxNames = SqlSchema.findAll({
  Request: SandboxHomeSchema,
  Result: Schema.Struct({ name: Schema.String }),
  execute: ({ provider, namespace }) =>
    Database.use((db) =>
      union(
        db
          .select({ name: agentSessionSandboxTable.instanceId })
          .from(agentSessionSandboxTable)
          .innerJoin(agentTable, eq(agentTable.id, agentSessionSandboxTable.agentId))
          .leftJoin(
            agentSandboxTable,
            eq(agentSandboxTable.sandboxId, agentSessionSandboxTable.sandboxId),
          )
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              eq(agentSessionSandboxTable.namespace, namespace),
              isNull(agentTable.archivedAt),
              isNull(agentSandboxTable.deletePendingSince),
            ),
          ),
        db
          .select({ name: agentSandboxTable.sandboxName })
          .from(agentSandboxTable)
          .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
          .where(
            and(
              isNull(agentSandboxTable.deletePendingSince),
              isNull(agentTable.archivedAt),
              ne(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASED),
              eq(agentTable.machine, AGENT_MACHINE.VERCEL),
              or(
                isNull(agentTable.sandboxProvider),
                eq(sql`${agentTable.sandboxProvider}`, provider),
              ),
              notExists(
                db
                  .select({ sessionId: agentSessionSandboxTable.sessionId })
                  .from(agentSessionSandboxTable)
                  .where(
                    and(
                      eq(agentSessionSandboxTable.sandboxId, agentSandboxTable.sandboxId),
                      or(
                        ne(agentSessionSandboxTable.provider, provider),
                        ne(agentSessionSandboxTable.namespace, namespace),
                      ),
                    ),
                  ),
              ),
            ),
          ),
      ),
    ),
});

const findUnrecordedActiveAgentSessionIds = SqlSchema.findAll({
  Request: SandboxHomeSchema,
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ provider, namespace }) =>
    Database.use((db) =>
      db
        .select({ sessionId: sql<string>`${conversations.runtimeSessionId}` })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(
            isNotNull(conversations.runtimeSessionId),
            isNull(agentTable.archivedAt),
            notExists(
              db
                .select({ sessionId: agentSessionSandboxTable.sessionId })
                .from(agentSessionSandboxTable)
                .where(
                  and(
                    eq(agentSessionSandboxTable.sessionId, conversations.runtimeSessionId),
                    eq(agentSessionSandboxTable.provider, provider),
                    eq(agentSessionSandboxTable.namespace, namespace),
                  ),
                ),
            ),
          ),
        ),
    ),
});

const upsertSessionSandbox = SqlSchema.findOneOption({
  Request: RecordSchema,
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: (record) =>
    Database.use((db) =>
      db
        .insert(agentSessionSandboxTable)
        .values({ ...record, sandboxId: sandboxIdNamed(record.instanceId) })
        .onConflictDoUpdate({
          target: agentSessionSandboxTable.sessionId,
          set: {
            agentId: record.agentId,
            provider: record.provider,
            namespace: record.namespace,
            instanceId: record.instanceId,
            sandboxId: sandboxIdNamed(record.instanceId),
            ...INSTANCE_STANDING,
            snapshotId: null,
            snapshotAt: null,
            ...NOT_TAKING,
            snapshotExpiresAt: null,
            recordedAt: record.recordedAt,
          },
        })
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const moveSessionSandbox = SqlSchema.findOneOption({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    recordedAt: Schema.Date,
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, instanceId, recordedAt }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({
          instanceId,
          sandboxId: sandboxIdNamed(instanceId),
          recordedAt,
          ...NOT_TAKING,
          ...INSTANCE_STANDING,
        })
        .where(eq(agentSessionSandboxTable.sessionId, sessionId))
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const insertSessionSandbox = SqlSchema.findOneOption({
  Request: RecordSchema,
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: (record) =>
    Database.use((db) =>
      db
        .insert(agentSessionSandboxTable)
        .values({ ...record, sandboxId: sandboxIdNamed(record.instanceId) })
        .onConflictDoNothing({ target: agentSessionSandboxTable.sessionId })
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const identified = <A, E, R>(
  record: Omit<typeof RecordSchema.Type, "namespace">,
  write: Effect.Effect<Option.Option<A>, E, R>,
) =>
  agentSandboxWritten(
    {
      name: record.instanceId,
      agentId: record.agentId,
      provider: record.provider,
      at: record.recordedAt,
    },
    write,
  );

const deleteSessionSandbox = SqlSchema.void({
  Request: Schema.Struct({ sessionId: Schema.String, instanceId: Schema.String }),
  execute: ({ sessionId, instanceId }) =>
    Database.use((db) =>
      db
        .delete(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        ),
    ),
});

const clearProviderWithoutSavedWork = SqlSchema.void({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) => {
      const sessionRowsOfAgent = (saved?: SQL) =>
        db
          .select({ sessionId: agentSessionSandboxTable.sessionId })
          .from(agentSessionSandboxTable)
          .where(and(eq(agentSessionSandboxTable.agentId, agentId), saved));

      return db
        .update(agentTable)
        .set({ sandboxProvider: null })
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.machine, AGENT_MACHINE.VERCEL),
            sql`${agentTable.startedFrom}->>'snapshot' is null`,
            notExists(sessionRowsOfAgent(isNotNull(agentSessionSandboxTable.snapshotId))),
            notExists(sessionRowsOfAgent()),
          ),
        );
    }),
});

const SnapshotWriteSchema = Schema.Struct({
  sessionId: Schema.String,
  instanceId: Schema.String,
  snapshotId: Schema.String,
  at: Schema.Date,
  expiresAt: Schema.NullOr(Schema.Date),
});

const updateSessionSnapshot = SqlSchema.findAll({
  Request: SnapshotWriteSchema,
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, instanceId, snapshotId, at, expiresAt }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ snapshotId, snapshotAt: at, snapshotExpiresAt: expiresAt, ...INSTANCE_STANDING })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        )
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const markPaused = SqlSchema.void({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    at: Schema.Date,
  }),
  execute: ({ sessionId, instanceId, at }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ snapshotAt: at })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            isNull(agentSessionSandboxTable.takingSource),
            or(
              isNull(agentSessionSandboxTable.snapshotAt),
              lt(agentSessionSandboxTable.snapshotAt, at),
            ),
          ),
        ),
    ),
});

const markInstanceDeleted = SqlSchema.void({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    instanceId: Schema.String,
    at: Schema.Date,
  }),
  execute: ({ provider, namespace, instanceId, at }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ instanceDeletedAt: at })
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            isNotNull(agentSessionSandboxTable.snapshotId),
          ),
        ),
    ),
});

const clearSessionSnapshot = SqlSchema.void({
  Request: Schema.Struct({ sessionId: Schema.String, snapshotId: Schema.String }),
  execute: ({ sessionId, snapshotId }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ snapshotId: null, snapshotAt: null, snapshotExpiresAt: null })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.snapshotId, snapshotId),
          ),
        ),
    ),
});

const markTaking = SqlSchema.findAll({
  Request: Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.String,
    since: Schema.Date,
    source: Schema.String,
    keepsSource: Schema.Boolean,
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, instanceId, since, source, keepsSource }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({
          takingSince: since,
          takingSource: source,
          takingSnapshotId: null,
          takingKeepsSource: keepsSource,
        })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            isNull(agentSessionSandboxTable.takingSource),
          ),
        )
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const markTakingId = SqlSchema.void({
  Request: Schema.Struct({
    sessionId: Schema.String,
    source: Schema.String,
    snapshotId: Schema.String,
  }),
  execute: ({ sessionId, source, snapshotId }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ takingSnapshotId: snapshotId })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.takingSource, source),
          ),
        ),
    ),
});

const promoteTaking = SqlSchema.findAll({
  Request: Schema.Struct({
    sessionId: Schema.String,
    reserved: Schema.String,
    source: Schema.String,
    since: Schema.Date,
    snapshotId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, reserved, source, since, snapshotId }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set({ takingSince: since, takingSource: source, takingSnapshotId: snapshotId })
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.takingSource, reserved),
          ),
        )
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const clearTaking = SqlSchema.findAll({
  Request: Schema.Struct({ sessionId: Schema.String, source: Schema.String }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ sessionId, source }) =>
    Database.use((db) =>
      db
        .update(agentSessionSandboxTable)
        .set(NOT_TAKING)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.takingSource, source),
          ),
        )
        .returning({ sessionId: agentSessionSandboxTable.sessionId }),
    ),
});

const SessionTakingSchema = Schema.Struct({
  instanceId: Schema.String,
  takingSince: Schema.Date,
  takingSource: Schema.String,
  takingSnapshotId: Schema.NullOr(Schema.String),
  takingKeepsSource: Schema.Boolean,
});

export type SessionTaking = typeof SessionTakingSchema.Type;

const TAKING_COLUMNS = {
  instanceId: agentSessionSandboxTable.instanceId,
  takingSince: sql<Date>`${agentSessionSandboxTable.takingSince}`,
  takingSource: sql<string>`${agentSessionSandboxTable.takingSource}`,
  takingSnapshotId: agentSessionSandboxTable.takingSnapshotId,
  takingKeepsSource: agentSessionSandboxTable.takingKeepsSource,
};

const findSessionTaking = SqlSchema.findOneOption({
  Request: Schema.Struct({
    sessionId: Schema.String,
    provider: Schema.String,
    namespace: Schema.String,
  }),
  Result: SessionTakingSchema,
  execute: ({ sessionId, provider, namespace }) =>
    Database.use((db) =>
      db
        .select(TAKING_COLUMNS)
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
            isNotNull(agentSessionSandboxTable.takingSource),
          ),
        )
        .limit(1),
    ),
});

const findInstanceSession = SqlSchema.findOneOption({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    agentId: Schema.String,
    instanceId: Schema.String,
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ provider, namespace, agentId, instanceId }) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
            eq(agentSessionSandboxTable.agentId, agentId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        )
        .limit(1),
    ),
});

const TakingSessionSandboxSchema = Schema.Struct({
  sessionId: Schema.String,
  agentId: Schema.String,
  ...SessionTakingSchema.fields,
});

export type TakingSessionSandbox = typeof TakingSessionSandboxSchema.Type;

const findTaking = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    since: Schema.Date,
    only: Schema.UndefinedOr(Schema.String),
    limit: Schema.Int,
  }),
  Result: TakingSessionSandboxSchema,
  execute: ({ provider, namespace, since, only, limit }) =>
    Database.use((db) =>
      db
        .select({
          sessionId: agentSessionSandboxTable.sessionId,
          agentId: agentSessionSandboxTable.agentId,
          ...TAKING_COLUMNS,
        })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
            isNotNull(agentSessionSandboxTable.takingSource),
            only === undefined ? undefined : eq(agentSessionSandboxTable.sessionId, only),
            lte(agentSessionSandboxTable.takingSince, since),
          ),
        )
        .orderBy(asc(agentSessionSandboxTable.takingSince))
        .limit(limit),
    ),
});

const findInstanceSnapshot = SqlSchema.findOneOption({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    agentId: Schema.String,
    instanceId: Schema.String,
  }),
  Result: Schema.Struct({ sessionId: Schema.String, snapshotId: Schema.String }),
  execute: ({ provider, namespace, agentId, instanceId }) =>
    Database.use((db) =>
      db
        .select({
          sessionId: agentSessionSandboxTable.sessionId,
          snapshotId: sql<string>`${agentSessionSandboxTable.snapshotId}`,
        })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
            eq(agentSessionSandboxTable.agentId, agentId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
            isNotNull(agentSessionSandboxTable.snapshotId),
          ),
        )
        .limit(1),
    ),
});

const startSnapshot = sql<string | null>`(${agentTable.startedFrom}->>'snapshot')`;

const startProvider = sql<string | null>`(${agentTable.startedFrom}->>'snapshotProvider')`;

const findProtectedSnapshotIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ snapshotId: Schema.String }),
  execute: (provider) =>
    Database.use((db) =>
      union(
        db
          .select({
            snapshotId: sql<string>`${baseSnapshotTable.snapshotId}`.as("snapshot_id"),
          })
          .from(baseSnapshotTable)
          .where(
            and(
              eq(baseSnapshotTable.provider, provider),
              eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
              isNotNull(baseSnapshotTable.snapshotId),
            ),
          ),
        db
          .select({
            snapshotId: sql<string>`${workspaceSeedTable.snapshotId}`.as("snapshot_id"),
          })
          .from(workspaceSeedTable)
          .where(eq(workspaceSeedTable.provider, provider)),
        db
          .select({
            snapshotId: sql<string>`${workspaceSeedTable.baseSnapshotId}`.as("snapshot_id"),
          })
          .from(workspaceSeedTable)
          .where(eq(workspaceSeedTable.provider, provider)),
        db
          .select({
            snapshotId: sql<string>`${agentSessionSandboxTable.snapshotId}`.as("snapshot_id"),
          })
          .from(agentSessionSandboxTable)
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              isNotNull(agentSessionSandboxTable.snapshotId),
            ),
          ),
        db
          .select({
            snapshotId: sql<string>`${agentSessionSandboxTable.takingSnapshotId}`.as("snapshot_id"),
          })
          .from(agentSessionSandboxTable)
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              isNotNull(agentSessionSandboxTable.takingSnapshotId),
            ),
          ),
        db
          .select({
            snapshotId: sql<string>`${startSnapshot}`.as("snapshot_id"),
          })
          .from(agentTable)
          .where(
            and(isNotNull(startSnapshot), or(eq(startProvider, provider), isNull(startProvider))),
          ),
        db
          .select({
            snapshotId: sql<string>`${sandboxReleaseTombstoneTable.snapshotId}`.as("snapshot_id"),
          })
          .from(sandboxReleaseTombstoneTable)
          .where(
            and(
              eq(sandboxReleaseTombstoneTable.provider, provider),
              isNotNull(sandboxReleaseTombstoneTable.snapshotId),
            ),
          ),
      ),
    ),
});

const findAgentReferencedSnapshotIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ snapshotId: Schema.String }),
  execute: (provider) =>
    Database.use((db) =>
      union(
        db
          .select({
            snapshotId: sql<string>`${agentSessionSandboxTable.snapshotId}`.as("snapshot_id"),
          })
          .from(agentSessionSandboxTable)
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              isNotNull(agentSessionSandboxTable.snapshotId),
            ),
          ),
        db
          .select({
            snapshotId: sql<string>`${agentSessionSandboxTable.takingSnapshotId}`.as("snapshot_id"),
          })
          .from(agentSessionSandboxTable)
          .where(
            and(
              eq(agentSessionSandboxTable.provider, provider),
              isNotNull(agentSessionSandboxTable.takingSnapshotId),
            ),
          ),
        db
          .select({
            snapshotId: sql<string>`${startSnapshot}`.as("snapshot_id"),
          })
          .from(agentTable)
          .where(
            and(isNotNull(startSnapshot), or(eq(startProvider, provider), isNull(startProvider))),
          ),
        db
          .select({
            snapshotId: sql<string>`${sandboxReleaseTombstoneTable.snapshotId}`.as("snapshot_id"),
          })
          .from(sandboxReleaseTombstoneTable)
          .where(
            and(
              eq(sandboxReleaseTombstoneTable.provider, provider),
              isNotNull(sandboxReleaseTombstoneTable.snapshotId),
            ),
          ),
      ),
    ),
});

const findProtectedSnapshotSources = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ source: Schema.String }),
  execute: (provider) =>
    Database.use((db) =>
      db
        .select({
          source: sql<string>`${agentSessionSandboxTable.takingSource}`,
        })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            isNotNull(agentSessionSandboxTable.takingSource),
          ),
        ),
    ),
});

const HeldSnapshotSchema = Schema.Struct({ provider: Schema.String, snapshotId: Schema.String });

const findSessionHolding = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    snapshotId: Schema.String,
    apartFrom: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ sessionId: Schema.String }),
  execute: ({ provider, snapshotId, apartFrom }) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId })
        .from(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.snapshotId, snapshotId),
            apartFrom === null ? undefined : ne(agentSessionSandboxTable.sessionId, apartFrom),
          ),
        )
        .limit(1),
    ),
});

const findForkWaiting = SqlSchema.findAll({
  Request: HeldSnapshotSchema,
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ provider, snapshotId }) =>
    Database.use((db) =>
      db
        .select({ agentId: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(startProvider, provider),
            eq(startSnapshot, snapshotId),
            notExists(
              db
                .select({ sessionId: agentSessionSandboxTable.sessionId })
                .from(agentSessionSandboxTable)
                .where(
                  and(
                    eq(agentSessionSandboxTable.agentId, agentTable.id),
                    isNotNull(agentSessionSandboxTable.snapshotId),
                  ),
                ),
            ),
          ),
        )
        .limit(1),
    ),
});

const startNamespace = sql<string>`coalesce(${agentTable.startedFrom}->>'snapshotNamespace', '')`;

const findStartSnapshot = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, namespace: Schema.String }),
  Result: Schema.Struct({ snapshotId: Schema.String, provider: Schema.NullOr(Schema.String) }),
  execute: ({ agentId, namespace }) =>
    Database.use((db) =>
      db
        .select({
          snapshotId: sql<string>`${startSnapshot}`,
          provider: sql<string | null>`${agentTable.startedFrom}->>'snapshotProvider'`,
        })
        .from(agentTable)
        .where(
          and(eq(agentTable.id, agentId), isNotNull(startSnapshot), eq(startNamespace, namespace)),
        )
        .limit(1),
    ),
});

const clearStartSnapshot = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, snapshotId: Schema.String }),
  execute: ({ agentId, snapshotId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          startedFrom: sql`${agentTable.startedFrom} - 'snapshot' - 'snapshotNamespace' - 'snapshotProvider'`,
        })
        .where(and(eq(agentTable.id, agentId), eq(startSnapshot, snapshotId))),
    ),
});

export function sessionSandboxOf(
  sessionId: string,
): SessionSandboxEffect<Option.Option<SessionSandbox>> {
  return findSessionSandbox(sessionId);
}

export function sessionAgentOf(sessionId: string): SessionSandboxEffect<Option.Option<string>> {
  return Effect.map(
    findSessionAgent(sessionId),
    Option.map((row) => row.agentId),
  );
}

export function sessionSandboxesOf(
  sessionIds: readonly string[],
): SessionSandboxEffect<readonly (SessionSandbox & { readonly sessionId: string })[]> {
  return sessionIds.length === 0 ? Effect.succeed([]) : findSessionSandboxes(sessionIds);
}

export function activeUnmigratedSandboxNames(
  home: SandboxHome,
): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findActiveUnmigratedSandboxNames(home), (rows) => rows.map((row) => row.name));
}

export function unrecordedActiveAgentSessionIds(
  home: SandboxHome,
): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findUnrecordedActiveAgentSessionIds(home), (rows) =>
    rows.map((row) => row.sessionId),
  );
}

export function protectedSnapshotIds(provider: string): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findProtectedSnapshotIds(provider), (rows) =>
    rows.map((row) => row.snapshotId),
  );
}

export function protectedSnapshotSources(
  provider: string,
): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findProtectedSnapshotSources(provider), (rows) =>
    rows.map((row) => row.source),
  );
}

const isHome = (stored: SandboxHome, home: SandboxHome) =>
  stored.provider === home.provider && stored.namespace === home.namespace;

export function settledSessionSandbox<E, R>(
  ask: SessionSandboxAsk,
  home: SandboxHome,
  settle: Effect.Effect<SessionSandboxInstance, E, R>,
): Effect.Effect<
  SessionSandboxInstance,
  E | SessionClaimBusy | SessionClaimLost | StoreFailure,
  Exclude<R, Scope.Scope> | DatabaseServices
> {
  return withSessionClaim(
    ask.sessionId,
    Effect.gen(function* () {
      const standing = yield* findSessionSandbox(ask.sessionId);

      if (Option.isSome(standing) && isHome(standing.value, home)) {
        return { ...home, instanceId: standing.value.instanceId };
      }

      const settled = yield* settle;
      const record = { ...ask, ...settled };
      yield* identified(record, upsertSessionSandbox(record));

      return settled;
    }),
  );
}

export function openedSessionSandbox<A extends { readonly instanceId: string }, E, R>(
  ask: SessionSandboxAsk,
  home: SandboxHome,
  open: (recorded: string | undefined) => Effect.Effect<A, E, R>,
): Effect.Effect<
  { readonly opened: A; readonly replaced: string | undefined },
  E | SessionClaimBusy | SessionClaimLost | StoreFailure,
  Exclude<R, Scope.Scope> | DatabaseServices
> {
  return withSessionClaim(
    ask.sessionId,
    Effect.gen(function* () {
      const standing = yield* findSessionSandbox(ask.sessionId);

      const recorded =
        Option.isSome(standing) && isHome(standing.value, home)
          ? standing.value.instanceId
          : undefined;

      const opened = yield* open(recorded);

      if (opened.instanceId === recorded) return { opened, replaced: undefined };

      const record = { ...ask, ...home, instanceId: opened.instanceId };

      yield* identified(
        record,
        recorded === undefined ? upsertSessionSandbox(record) : moveSessionSandbox(record),
      );

      return { opened, replaced: recorded };
    }),
  );
}

export function adoptedSessionSandbox(
  ask: SessionSandboxAsk,
  instance: SessionSandboxInstance,
): SessionSandboxEffect<SessionSandbox> {
  return Effect.andThen(
    identified({ ...ask, ...instance }, insertSessionSandbox({ ...ask, ...instance })),
    Effect.map(findSessionSandbox(ask.sessionId), (stored) =>
      Option.getOrElse(stored, () => ({
        ...instance,
        agentId: ask.agentId,
        ...INSTANCE_STANDING,
        snapshotId: null,
        snapshotAt: null,
        snapshotExpiresAt: null,
      })),
    ),
  );
}

export function recordSessionSourceMissed(sessionId: string, at: Date): SessionSandboxEffect<void> {
  return markSourceMissed({ sessionId, at });
}

export function sessionSourceMissed(sessionId: string): SessionSandboxEffect<boolean> {
  return Effect.map(findSourceMissed(sessionId), Option.isSome);
}

export interface SessionSandboxRunning {
  readonly sessionId: string;
  readonly instanceId: string;
  readonly running: string;
}

export function recordSessionSandboxReadied(
  running: SessionSandboxRunning,
  runner: string,
): SessionSandboxEffect<void> {
  return markReadied({ ...running, runner });
}

export function forgetSessionSandboxReadied(
  sessionId: string,
  instanceId: string,
): SessionSandboxEffect<void> {
  return markReadied({ sessionId, instanceId, running: null, runner: null });
}

export function sessionSandboxReadiedRunner(
  running: SessionSandboxRunning,
): SessionSandboxEffect<Option.Option<string>> {
  return Effect.map(
    findReadied(running),
    Option.map((found) => found.runner),
  );
}

export function recordSessionSandboxCheckedOut(
  running: SessionSandboxRunning,
): SessionSandboxEffect<void> {
  return markCheckedOut(running);
}

export function forgetSessionSandboxCheckedOut(
  sessionId: string,
  instanceId: string,
): SessionSandboxEffect<void> {
  return markCheckedOut({ sessionId, instanceId, running: null });
}

export function sessionSandboxCheckedOut(
  running: SessionSandboxRunning,
): SessionSandboxEffect<boolean> {
  return Effect.map(findCheckedOut(running), Option.isSome);
}

export function forgetSessionSandbox(
  sessionId: string,
  instanceId: string,
): SessionSandboxEffect<void> {
  return deleteSessionSandbox({ sessionId, instanceId });
}

export function forgetSessionSandboxDrainingProvider(
  agentId: string,
  sessionId: string,
  instanceId: string,
): SessionSandboxEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(
        deleteSessionSandbox({ sessionId, instanceId }),
        clearProviderWithoutSavedWork(agentId),
      ),
    ),
  );
}

export function recordSessionSandboxPaused(
  sessionId: string,
  instanceId: string,
  at: Date,
): SessionSandboxEffect<void> {
  return markPaused({ sessionId, instanceId, at });
}

export function recordSessionSnapshot(
  sessionId: string,
  instanceId: string,
  snapshot: SessionSnapshot,
): SessionSandboxEffect<SessionSnapshotRecord> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${sessionId}, 43))`;
        const standing = yield* findSessionSandbox(sessionId);

        if (Option.isNone(standing) || standing.value.instanceId !== instanceId) {
          return { kept: false } as const;
        }

        const updated = yield* updateSessionSnapshot({
          sessionId,
          instanceId,
          snapshotId: snapshot.id,
          at: snapshot.at,
          expiresAt: snapshot.expiresAt ?? null,
        });

        if (updated.length === 0) return { kept: false } as const;

        return { kept: true, replaced: standing.value.snapshotId ?? undefined } as const;
      }),
    ),
  );
}

export function markSessionSnapshotTaking(
  taking: SessionSnapshotTaking,
  instanceId: string,
  since: Date,
): Effect.Effect<boolean, StoreFailure | SessionClaimLost, DatabaseServices> {
  return withSessionClaim(
    taking.sessionId,
    Effect.map(
      markTaking({ ...taking, instanceId, since, keepsSource: false }),
      (marked) => marked.length > 0,
    ),
    Duration.zero,
  ).pipe(Effect.catchTag("SessionClaimBusy", () => Effect.succeed(false)));
}

export function reserveSessionSnapshotTakingClaimed(
  taking: SessionSnapshotTaking,
  instanceId: string,
  since: Date,
  keepsSource: boolean,
): SessionSandboxEffect<boolean> {
  return Effect.map(
    markTaking({ ...taking, instanceId, since, keepsSource }),
    (marked) => marked.length > 0,
  );
}

export function promoteSessionSnapshotTaking(
  sessionId: string,
  reserved: string,
  source: string,
  since: Date,
  snapshotId: string | null,
): SessionSandboxEffect<boolean> {
  return Effect.map(
    promoteTaking({ sessionId, reserved, source, since, snapshotId }),
    (promoted) => promoted.length > 0,
  );
}

export function sessionSnapshotTakingOf(
  sessionId: string,
  home: SandboxHome,
): SessionSandboxEffect<Option.Option<SessionTaking>> {
  return findSessionTaking({ sessionId, ...home });
}

export function recordSessionSnapshotTakingId(
  taking: SessionSnapshotTaking,
  snapshotId: string,
): SessionSandboxEffect<void> {
  return markTakingId({ ...taking, snapshotId });
}

export function forgetSessionSnapshotTaking(
  taking: SessionSnapshotTaking,
): SessionSandboxEffect<boolean> {
  return Effect.map(clearTaking(taking), (cleared) => cleared.length > 0);
}

export function recordSessionSnapshotTaken(
  take: SessionSnapshotTake,
): SessionSandboxEffect<SessionSnapshotTaken> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${take.sessionId}, 43))`;

        if (!(yield* forgetSessionSnapshotTaking(take))) return { claimed: false } as const;

        const saved = yield* recordSessionSnapshot(take.sessionId, take.instanceId, {
          id: take.snapshotId,
          at: take.at,
          expiresAt: take.expiresAt,
        });

        return { claimed: true, ...saved } as const;
      }),
    ),
  );
}

export function takingSessionSandboxes(
  home: SandboxHome,
  since: Date,
  limit: number,
  only?: string,
): SessionSandboxEffect<readonly TakingSessionSandbox[]> {
  return findTaking({ ...home, since, limit, only });
}

export function recordSessionInstanceDeleted(
  home: SandboxHome,
  instanceId: string,
  at: Date,
): SessionSandboxEffect<void> {
  return markInstanceDeleted({ ...home, instanceId, at });
}

export function forgetSessionSnapshot(
  sessionId: string,
  snapshotId: string,
): SessionSandboxEffect<void> {
  return clearSessionSnapshot({ sessionId, snapshotId });
}

export function instanceSessionOf(
  home: SandboxHome,
  agentId: string,
  instanceId: string,
): SessionSandboxEffect<Option.Option<string>> {
  return Effect.map(
    findInstanceSession({ ...home, agentId, instanceId }),
    Option.map((row) => row.sessionId),
  );
}

export function instanceSnapshotOf(
  home: SandboxHome,
  agentId: string,
  instanceId: string,
): SessionSandboxEffect<
  Option.Option<{ readonly sessionId: string; readonly snapshotId: string }>
> {
  return findInstanceSnapshot({ ...home, agentId, instanceId });
}

export function snapshotStillNeeded(
  provider: string,
  snapshotId: string,
  apartFromSession: string | null = null,
): SessionSandboxEffect<boolean> {
  return Effect.gen(function* () {
    const holding = yield* findSessionHolding({
      provider,
      snapshotId,
      apartFrom: apartFromSession,
    });

    if (holding.length > 0) return true;

    return (yield* findForkWaiting({ provider, snapshotId })).length > 0;
  });
}

export interface AgentStartSnapshot {
  readonly snapshotId: string;
  readonly provider: string | null;
}

export function agentStartSnapshotOf(
  agentId: string,
  namespace: string,
): SessionSandboxEffect<Option.Option<AgentStartSnapshot>> {
  return findStartSnapshot({ agentId, namespace });
}

export function forgetAgentStartSnapshot(
  agentId: string,
  snapshotId: string,
): SessionSandboxEffect<void> {
  return clearStartSnapshot({ agentId, snapshotId });
}

export function referencedDriveSandboxNames(
  home: SandboxHome,
): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findReferencedDriveSandboxNames(home), (rows) => rows.map((row) => row.name));
}

export function agentReferencedSnapshotIds(
  provider: string,
): SessionSandboxEffect<readonly string[]> {
  return Effect.map(findAgentReferencedSnapshotIds(provider), (rows) =>
    rows.map((row) => row.snapshotId),
  );
}
