import {
  DEFAULT_SANDBOX_PROVIDER,
  SANDBOX_PROVIDER_KEYS,
  SANDBOX_RECORD_KIND,
  type SandboxProviderKey,
  TURN_UNFINISHED,
  type TurnStatus,
} from "@repo/wire";
import {
  and,
  asc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import {
  AGENT_SANDBOX_STATE,
  AGENT_SANDBOX_TRANSITIONS,
  type AgentSandboxState,
  agentSandboxTable,
} from "../schemas/agent-sandbox.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";
import { device } from "../schemas/device.js";
import { HOST_SANDBOX_STATE, hostSandboxTable } from "../schemas/host-sandbox.js";
import { sandboxNamespaceRecordTable } from "../schemas/sandbox-namespace-record.js";
import { conversations, turns } from "../schemas/storage.js";
import { forgetAgentSandboxBeats, forgetAgentSandboxTerminals } from "./agent-sandbox-holds.js";
import {
  recordSessionInstanceDeleted,
  recordSessionSnapshotTaken,
  type SandboxHome,
  type SessionSnapshotTake,
  type SessionSnapshotTaken,
} from "./agent-session-sandboxes.js";
import { seenSince } from "./device-presence.js";
import { deviceTakesVmRequests } from "./host-sandboxes.js";
import { agentAtWork } from "./turn-standing.js";

type SandboxUseEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

function movesInto(to: AgentSandboxState): AgentSandboxState[] {
  return Object.values(AGENT_SANDBOX_STATE).filter((from) => {
    const moves: readonly AgentSandboxState[] = AGENT_SANDBOX_TRANSITIONS[from];

    return moves.includes(to);
  });
}

function mayWrite(to: AgentSandboxState, stays: boolean) {
  return inArray(agentSandboxTable.state, stays ? [to, ...movesInto(to)] : movesInto(to));
}

function notBootingSince(usedBy: Date) {
  return or(isNull(agentSandboxTable.bootingSince), lte(agentSandboxTable.bootingSince, usedBy));
}

function unusedBy(usedBy: Date) {
  return and(lte(agentSandboxTable.usedAt, usedBy), notBootingSince(usedBy));
}

const savedAndDeleted = exists(
  queryBuilder
    .select({ sessionId: agentSessionSandboxTable.sessionId })
    .from(agentSessionSandboxTable)
    .where(
      and(
        eq(agentSessionSandboxTable.agentId, agentSandboxTable.agentId),
        eq(agentSessionSandboxTable.instanceId, agentSandboxTable.sandboxName),
        isNotNull(agentSessionSandboxTable.instanceDeletedAt),
        isNotNull(agentSessionSandboxTable.snapshotId),
      ),
    ),
);

function releaseDue(bounds: AgentSandboxReleaseBounds) {
  return or(
    and(unusedBy(bounds.usedBy), not(savedAndDeleted)),
    unusedBy(bounds.savedUsedBy),
    and(
      unusedBy(bounds.archivedBy),
      exists(
        queryBuilder
          .select({ id: agentTable.id })
          .from(agentTable)
          .where(
            and(
              eq(agentTable.id, agentSandboxTable.agentId),
              lte(agentTable.archivedAt, bounds.archivedBy),
            ),
          ),
      ),
    ),
  );
}

export interface AgentSandboxReleaseBounds {
  readonly usedBy: Date;
  readonly savedUsedBy: Date;
  readonly archivedBy: Date;
}

const BoundsSchema = Schema.Struct({
  usedBy: Schema.Date,
  savedUsedBy: Schema.Date,
  archivedBy: Schema.Date,
});

const UseSchema = Schema.Struct({
  sandboxName: Schema.String,
  at: Schema.Date,
  writtenBefore: Schema.Date,
});

export type AgentSandboxUse = typeof UseSchema.Type;

const StandingUseSchema = Schema.Struct({
  usedAt: Schema.Date,
  bootingSince: Schema.NullOr(Schema.Date),
});

export type AgentSandboxStandingUse = typeof StandingUseSchema.Type;

const STANDING_USE_COLUMNS = {
  usedAt: agentSandboxTable.usedAt,
  bootingSince: agentSandboxTable.bootingSince,
};

const upsertOpen = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...UseSchema.fields, agentId: Schema.String }),
  Result: StandingUseSchema,
  execute: ({ sandboxName, agentId, at, writtenBefore }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxTable)
        .values({ sandboxName, agentId, usedAt: at, state: AGENT_SANDBOX_STATE.LIVE })
        .onConflictDoUpdate({
          target: agentSandboxTable.sandboxName,
          set: { agentId, usedAt: at, state: AGENT_SANDBOX_STATE.LIVE },
          setWhere: sql`${lt(agentSandboxTable.usedAt, writtenBefore)} or ${mayWrite(
            AGENT_SANDBOX_STATE.LIVE,
            false,
          )}`,
        })
        .returning(STANDING_USE_COLUMNS),
    ),
});

const updateUse = SqlSchema.findOneOption({
  Request: UseSchema,
  Result: StandingUseSchema,
  execute: ({ sandboxName, at, writtenBefore }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ usedAt: at })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            lt(agentSandboxTable.usedAt, writtenBefore),
          ),
        )
        .returning(STANDING_USE_COLUMNS),
    ),
});

const StateSchema = Schema.Literals([
  AGENT_SANDBOX_STATE.LIVE,
  AGENT_SANDBOX_STATE.RELEASING,
  AGENT_SANDBOX_STATE.RELEASED,
]);

export type AgentSandboxRelease = RowOf<typeof findRelease>;

function releaseWanted(bounds: AgentSandboxReleaseBounds, releasing: boolean) {
  return releasing
    ? eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASING)
    : and(eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE), releaseDue(bounds));
}

const sessionsNaming = (db: DatabaseClient, placed?: SQL) =>
  db
    .select({ sessionId: agentSessionSandboxTable.sessionId })
    .from(agentSessionSandboxTable)
    .where(and(eq(agentSessionSandboxTable.instanceId, agentSandboxTable.sandboxName), placed));

function namespaceHolds(db: DatabaseClient, namespace: string, providers: readonly string[]) {
  return or(
    exists(
      sessionsNaming(
        db,
        and(
          eq(agentSessionSandboxTable.namespace, namespace),
          inArray(agentSessionSandboxTable.provider, [...providers]),
        ),
      ),
    ),
    and(
      notExists(sessionsNaming(db)),
      or(
        sql`starts_with(${agentSandboxTable.sandboxName}, ${namespace})`,
        exists(
          db
            .select({ id: sandboxNamespaceRecordTable.id })
            .from(sandboxNamespaceRecordTable)
            .where(
              and(
                eq(sandboxNamespaceRecordTable.namespace, namespace),
                inArray(sandboxNamespaceRecordTable.provider, [...providers]),
                eq(sandboxNamespaceRecordTable.kind, SANDBOX_RECORD_KIND.SANDBOX),
                eq(sandboxNamespaceRecordTable.id, agentSandboxTable.sandboxName),
              ),
            ),
        ),
      ),
    ),
  );
}

const findReleasable = SqlSchema.findAll({
  Request: Schema.Struct({
    ...BoundsSchema.fields,
    namespace: Schema.String,
    providers: Schema.Array(Schema.String),
    limit: Schema.Int,
    releasing: Schema.Boolean,
  }),
  Result: Schema.Struct({
    sandboxName: Schema.String,
    state: StateSchema,
    host: Schema.NullOr(
      Schema.Struct({ id: Schema.String, userId: Schema.String, lastSeenAt: Schema.Date }),
    ),
  }),
  execute: ({ namespace, providers, limit, releasing, ...bounds }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          state: agentSandboxTable.state,
          host: { id: device.id, userId: device.userId, lastSeenAt: device.lastSeenAt },
        })
        .from(agentSandboxTable)
        .leftJoin(hostSandboxTable, eq(hostSandboxTable.name, agentSandboxTable.sandboxName))
        .leftJoin(device, eq(device.id, hostSandboxTable.deviceId))
        .where(
          and(
            releaseWanted(bounds, releasing),
            or(
              and(isNull(hostSandboxTable.name), namespaceHolds(db, namespace, providers)),
              and(
                isNotNull(hostSandboxTable.name),
                isNull(device.removedAt),
                isNull(device.awayAt),
                deviceTakesVmRequests,
              ),
            ),
          ),
        )
        .orderBy(
          ...(releasing ? [sql`${agentSandboxTable.releaseAttemptedAt} asc nulls first`] : []),
          asc(agentSandboxTable.usedAt),
        )
        .limit(limit),
    ),
});

function deletedHostDue(bounds: AgentSandboxReleaseBounds) {
  return and(
    or(releaseWanted(bounds, false), releaseWanted(bounds, true)),
    exists(
      queryBuilder
        .select({ name: hostSandboxTable.name })
        .from(hostSandboxTable)
        .where(
          and(
            eq(hostSandboxTable.name, agentSandboxTable.sandboxName),
            eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.DELETED),
          ),
        ),
    ),
  );
}

const settleDeletedHostReleases = SqlSchema.findAll({
  Request: Schema.Struct({ ...BoundsSchema.fields, limit: Schema.Int }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ limit, ...bounds }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASED, bootingSince: null })
        .where(
          and(
            inArray(
              agentSandboxTable.sandboxName,
              queryBuilder
                .select({ sandboxName: agentSandboxTable.sandboxName })
                .from(agentSandboxTable)
                .where(deletedHostDue(bounds))
                .orderBy(asc(agentSandboxTable.usedAt))
                .limit(limit),
            ),
            deletedHostDue(bounds),
          ),
        )
        .returning({ sandboxName: agentSandboxTable.sandboxName }),
    ),
});

const markReleaseAttempted = SqlSchema.void({
  Request: Schema.Struct({ sandboxNames: Schema.Array(Schema.String), at: Schema.Date }),
  execute: ({ sandboxNames, at }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ releaseAttemptedAt: at })
        .where(
          and(
            inArray(agentSandboxTable.sandboxName, [...sandboxNames]),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASING),
          ),
        ),
    ),
});

const markReleasing = SqlSchema.findAll({
  Request: Schema.Struct({ ...BoundsSchema.fields, sandboxName: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName, ...bounds }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASING })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            mayWrite(AGENT_SANDBOX_STATE.RELEASING, false),
            releaseDue(bounds),
          ),
        )
        .returning({ sandboxName: agentSandboxTable.sandboxName }),
    ),
});

const findRelease = findRowOption({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          agentId: agentSandboxTable.agentId,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          usedAt: agentSandboxTable.usedAt,
          archivedAt: agentTable.archivedAt,
          state: agentSandboxTable.state,
          saved: sql<boolean>`${savedAndDeleted}`,
          atWork: sql<boolean>`${agentAtWork()}`,
        })
        .from(agentSandboxTable)
        .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
        .where(eq(agentSandboxTable.sandboxName, sandboxName)),
    ),
});

const RunningSandboxSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  sessionId: Schema.String,
});

export type RunningAgentSandbox = typeof RunningSandboxSchema.Type;

const findRunningOfWorkspace = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, usedSince: Schema.Date }),
  Result: RunningSandboxSchema,
  execute: ({ organizationId, usedSince }) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          sessionId: sql<string>`${conversations.runtimeSessionId}`,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .innerJoin(
          agentSandboxTable,
          and(
            eq(agentSandboxTable.sandboxName, sandboxRecordedFor(conversations.runtimeSessionId)),
            eq(agentSandboxTable.agentId, agentTable.id),
          ),
        )
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            isNotNull(conversations.runtimeSessionId),
            isNotNull(agentTable.userId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            isNull(agentSandboxTable.bootingSince),
            gt(agentSandboxTable.usedAt, usedSince),
          ),
        ),
    ),
});

const settleReleasing = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, state: StateSchema }),
  execute: ({ sandboxName, state }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASING),
          ),
        ),
    ),
});

const upsertBooting = SqlSchema.findOneOption({
  Request: Schema.Struct({ sandboxName: Schema.String, agentId: Schema.String, at: Schema.Date }),
  Result: StandingUseSchema,
  execute: ({ sandboxName, agentId, at }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxTable)
        .values({
          sandboxName,
          agentId,
          usedAt: at,
          state: AGENT_SANDBOX_STATE.LIVE,
          bootingSince: at,
        })
        .onConflictDoUpdate({
          target: agentSandboxTable.sandboxName,
          set: { agentId, state: AGENT_SANDBOX_STATE.LIVE, bootingSince: at },
          setWhere: mayWrite(AGENT_SANDBOX_STATE.LIVE, true),
        })
        .returning(STANDING_USE_COLUMNS),
    ),
});

const clearBooting = SqlSchema.findOneOption({
  Request: Schema.Struct({ sandboxName: Schema.String, usedAt: Schema.NullOr(Schema.Date) }),
  Result: StandingUseSchema,
  execute: ({ sandboxName, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set(usedAt === null ? { bootingSince: null } : { bootingSince: null, usedAt })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            isNotNull(agentSandboxTable.bootingSince),
          ),
        )
        .returning(STANDING_USE_COLUMNS),
    ),
});

const markReleased = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASED, bootingSince: null })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            mayWrite(AGENT_SANDBOX_STATE.RELEASED, false),
          ),
        ),
    ),
});

const markStopped = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, usedAt: Schema.Date }),
  execute: ({ sandboxName, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({
          usedAt: sql`least(${agentSandboxTable.usedAt}, ${usedAt.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            isNull(agentSandboxTable.bootingSince),
          ),
        ),
    ),
});

const markAgentUnused = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, usedAt: Schema.Date }),
  execute: ({ agentId, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({
          usedAt: sql`least(${agentSandboxTable.usedAt}, ${usedAt.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(agentSandboxTable.agentId, agentId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            isNull(agentSandboxTable.bootingSince),
          ),
        ),
    ),
});

const markIdleUnused = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    idleBy: Schema.Date,
    usedAt: Schema.Date,
    limit: Schema.Int,
  }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ provider, namespace, idleBy, usedAt, limit }) =>
    Database.use((db) => {
      const idle = and(
        eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
        isNull(agentSandboxTable.bootingSince),
        lte(agentSandboxTable.usedAt, idleBy),
        gt(agentSandboxTable.usedAt, usedAt),
      );

      return db
        .update(agentSandboxTable)
        .set({ usedAt })
        .where(
          and(
            inArray(
              agentSandboxTable.sandboxName,
              db
                .select({ sandboxName: agentSandboxTable.sandboxName })
                .from(agentSandboxTable)
                .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
                .innerJoin(
                  agentSessionSandboxTable,
                  and(
                    eq(agentSessionSandboxTable.instanceId, agentSandboxTable.sandboxName),
                    eq(agentSessionSandboxTable.agentId, agentSandboxTable.agentId),
                  ),
                )
                .where(
                  and(
                    idle,
                    eq(sql`${agentTable.sandboxProvider}`, provider),
                    eq(agentSessionSandboxTable.provider, provider),
                    eq(agentSessionSandboxTable.namespace, namespace),
                  ),
                )
                .orderBy(asc(agentSandboxTable.usedAt))
                .limit(limit),
            ),
            idle,
          ),
        )
        .returning({ sandboxName: agentSandboxTable.sandboxName });
    }),
});

const IdleSandboxSchema = Schema.Struct({
  sandboxName: Schema.String,
  agentId: Schema.String,
  userId: Schema.String,
  sessionId: Schema.String,
});

export type IdleAgentSandbox = typeof IdleSandboxSchema.Type;

const turnsOf = (db: DatabaseClient, conversationId: SQLWrapper, statuses: readonly TurnStatus[]) =>
  db
    .select({ id: turns.id })
    .from(turns)
    .where(and(eq(turns.conversationId, conversationId), inArray(turns.status, [...statuses])));

const findIdle = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    usedBy: Schema.Date,
    usedAfter: Schema.UndefinedOr(Schema.Date),
    bootingBy: Schema.Date,
    only: Schema.UndefinedOr(Schema.String),
    limit: Schema.Int,
    providers: Schema.Array(Schema.Literals(SANDBOX_PROVIDER_KEYS)),
  }),
  Result: IdleSandboxSchema,
  execute: ({ provider, namespace, usedBy, usedAfter, bootingBy, only, limit, providers }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          agentId: agentSandboxTable.agentId,
          userId: agentTable.userId,
          sessionId: agentSessionSandboxTable.sessionId,
        })
        .from(agentSandboxTable)
        .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
        .innerJoin(
          agentSessionSandboxTable,
          and(
            eq(agentSessionSandboxTable.agentId, agentSandboxTable.agentId),
            eq(agentSessionSandboxTable.instanceId, agentSandboxTable.sandboxName),
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
          ),
        )
        .where(
          and(
            isNotNull(agentTable.userId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            only === undefined ? undefined : eq(agentSandboxTable.sandboxName, only),
            notBootingSince(bootingBy),
            lte(agentSandboxTable.usedAt, usedBy),
            usedAfter === undefined ? undefined : gt(agentSandboxTable.usedAt, usedAfter),
            inArray(sql`coalesce(${agentTable.sandboxProvider}, ${DEFAULT_SANDBOX_PROVIDER})`, [
              ...providers,
            ]),
            isNull(agentSessionSandboxTable.takingSource),
            or(
              isNull(agentSessionSandboxTable.snapshotAt),
              lt(agentSessionSandboxTable.snapshotAt, agentSandboxTable.usedAt),
            ),
            not(agentAtWork()),
          ),
        )
        .orderBy(asc(agentSandboxTable.usedAt))
        .limit(limit),
    ),
});

const findPausedUnused = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    unusedSince: Schema.Date,
    only: Schema.UndefinedOr(Schema.String),
    limit: Schema.Int,
  }),
  Result: IdleSandboxSchema,
  execute: ({ provider, namespace, unusedSince, only, limit }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          agentId: agentSandboxTable.agentId,
          userId: agentTable.userId,
          sessionId: agentSessionSandboxTable.sessionId,
        })
        .from(agentSandboxTable)
        .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
        .innerJoin(
          agentSessionSandboxTable,
          and(
            eq(agentSessionSandboxTable.agentId, agentSandboxTable.agentId),
            eq(agentSessionSandboxTable.instanceId, agentSandboxTable.sandboxName),
            eq(agentSessionSandboxTable.provider, provider),
            eq(agentSessionSandboxTable.namespace, namespace),
          ),
        )
        .where(
          and(
            isNotNull(agentTable.userId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            only === undefined ? undefined : eq(agentSandboxTable.sandboxName, only),
            notBootingSince(unusedSince),
            isNull(agentSandboxTable.deletePendingSince),
            isNull(agentSessionSandboxTable.instanceDeletedAt),
            isNull(agentSessionSandboxTable.takingSource),
            lte(agentSessionSandboxTable.snapshotAt, unusedSince),
            gte(agentSessionSandboxTable.snapshotAt, agentSandboxTable.usedAt),
            notExists(turnsOf(db, agentTable.conversationId, TURN_UNFINISHED)),
          ),
        )
        .orderBy(asc(agentSessionSandboxTable.snapshotAt))
        .limit(limit),
    ),
});

const markDeletePending = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, at: Schema.Date }),
  execute: ({ sandboxName, at }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ deletePendingSince: at })
        .where(eq(agentSandboxTable.sandboxName, sandboxName)),
    ),
});

const clearDeletePending = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ deletePendingSince: null })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            isNotNull(agentSandboxTable.deletePendingSince),
          ),
        ),
    ),
});

function unusedSinceDeletePending() {
  return and(
    eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
    or(
      isNull(agentSandboxTable.bootingSince),
      lte(agentSandboxTable.bootingSince, agentSandboxTable.deletePendingSince),
    ),
    isNotNull(agentSandboxTable.deletePendingSince),
    lte(agentSandboxTable.usedAt, agentSandboxTable.deletePendingSince),
  );
}

const DeletePendingSandboxSchema = Schema.Struct({
  sandboxName: Schema.String,
  agentId: Schema.String,
});

export type DeletePendingAgentSandbox = typeof DeletePendingSandboxSchema.Type;

const findDeletePending = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    only: Schema.UndefinedOr(Schema.String),
    limit: Schema.Int,
  }),
  Result: DeletePendingSandboxSchema,
  execute: ({ provider, namespace, only, limit }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          agentId: agentSandboxTable.agentId,
        })
        .from(agentSandboxTable)
        .where(
          and(
            unusedSinceDeletePending(),
            only === undefined ? undefined : eq(agentSandboxTable.sandboxName, only),
            exists(
              db
                .select({ sessionId: agentSessionSandboxTable.sessionId })
                .from(agentSessionSandboxTable)
                .where(
                  and(
                    eq(agentSessionSandboxTable.agentId, agentSandboxTable.agentId),
                    eq(agentSessionSandboxTable.provider, provider),
                    eq(agentSessionSandboxTable.namespace, namespace),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(agentSandboxTable.deletePendingSince))
        .limit(limit),
    ),
});

const findStillDeletePending = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName })
        .from(agentSandboxTable)
        .where(and(eq(agentSandboxTable.sandboxName, sandboxName), unusedSinceDeletePending())),
    ),
});

export function sandboxRecordedFor(session: SQLWrapper): SQL<string | null> {
  return sql<
    string | null
  >`(select ${agentSessionSandboxTable.instanceId} from ${agentSessionSandboxTable} where ${agentSessionSandboxTable.sessionId} = ${session})`;
}

export function recordAgentSandboxBooting(
  agentId: string,
  sandboxName: string,
  at: Date,
): SandboxUseEffect<Option.Option<AgentSandboxStandingUse>> {
  return upsertBooting({ sandboxName, agentId, at });
}

export function recordAgentSandboxBooted(
  sandboxName: string,
  at: Date,
): SandboxUseEffect<Option.Option<AgentSandboxStandingUse>> {
  return clearBooting({ sandboxName, usedAt: at });
}

export function recordAgentSandboxBootFailed(
  sandboxName: string,
): SandboxUseEffect<Option.Option<AgentSandboxStandingUse>> {
  return clearBooting({ sandboxName, usedAt: null });
}

function forgettingHolds(
  sandboxName: string,
  mark: SandboxUseEffect<void>,
): SandboxUseEffect<void> {
  return Effect.andThen(
    inTransaction(Effect.andThen(forgetAgentSandboxTerminals(sandboxName), mark)),
    forgetAgentSandboxBeats([sandboxName]),
  );
}

export function recordAgentSandboxDiscarded(sandboxName: string): SandboxUseEffect<void> {
  return forgettingHolds(sandboxName, markReleased({ sandboxName }));
}

export function recordAgentSandboxReplaced(sandboxName: string): SandboxUseEffect<void> {
  return forgettingHolds(sandboxName, markReleased({ sandboxName }));
}

export function recordAgentSandboxReplacedUndeleted(
  sandboxName: string,
  at: Date,
): SandboxUseEffect<void> {
  return forgettingHolds(sandboxName, markDeletePending({ sandboxName, at }));
}

export function recordAgentSandboxOpen(
  agentId: string,
  use: AgentSandboxUse,
): SandboxUseEffect<Option.Option<AgentSandboxStandingUse>> {
  return upsertOpen({ ...use, agentId });
}

export function recordAgentSandboxUse(
  use: AgentSandboxUse,
): SandboxUseEffect<Option.Option<AgentSandboxStandingUse>> {
  return updateUse(use);
}

export function recordAgentSandboxStopped(
  sandboxName: string,
  usedAt: Date,
): SandboxUseEffect<void> {
  return forgettingHolds(sandboxName, markStopped({ sandboxName, usedAt }));
}

export function recordAgentSandboxesUnused(agentId: string, usedAt: Date): SandboxUseEffect<void> {
  return markAgentUnused({ agentId, usedAt });
}

export interface IdleSandboxesUnused {
  readonly idleBy: Date;
  readonly usedAt: Date;
  readonly limit: number;
}

export function recordIdleSandboxesUnused(
  home: SandboxHome,
  idle: IdleSandboxesUnused,
): SandboxUseEffect<number> {
  return Effect.map(markIdleUnused({ ...home, ...idle }), (rows) => rows.length);
}

export interface SandboxReleaseScope {
  readonly namespace: string;
  readonly providers: readonly string[];
}

export function releasableAgentSandboxes(
  scope: SandboxReleaseScope,
  bounds: AgentSandboxReleaseBounds,
  limit: number,
  since: Date,
): SandboxUseEffect<
  ReadonlyArray<{ readonly sandboxName: string; readonly state: AgentSandboxState }>
> {
  return Effect.gen(function* () {
    const [due, releasing] = yield* Effect.all([
      findReleasable({ ...scope, ...bounds, limit, releasing: false }),
      findReleasable({ ...scope, ...bounds, limit, releasing: true }),
    ]);

    const rows = [...due, ...releasing];

    const hosts = yield* seenSince(
      rows.flatMap(({ host }) => (host === null ? [] : [host])),
      since,
    );

    const online = new Set(hosts.map((host) => host.id));

    return rows.flatMap(({ sandboxName, state, host }) =>
      host === null || online.has(host.id) ? [{ sandboxName, state }] : [],
    );
  });
}

export function settleDeletedHostSandboxReleases(
  bounds: AgentSandboxReleaseBounds,
  limit: number,
): SandboxUseEffect<number> {
  const settled = Effect.gen(function* () {
    const rows = yield* settleDeletedHostReleases({ ...bounds, limit });

    yield* Effect.forEach(rows, ({ sandboxName }) => forgetAgentSandboxTerminals(sandboxName), {
      discard: true,
    });

    return rows.map(({ sandboxName }) => sandboxName);
  });

  return Effect.gen(function* () {
    const sandboxNames = yield* inTransaction(settled);
    yield* forgetAgentSandboxBeats(sandboxNames);

    return sandboxNames.length;
  });
}

export function recordAgentSandboxReleasesAttempted(
  sandboxNames: readonly string[],
  at: Date,
): SandboxUseEffect<void> {
  return sandboxNames.length === 0 ? Effect.void : markReleaseAttempted({ sandboxNames, at });
}

export function markAgentSandboxReleasing(
  sandboxName: string,
  bounds: AgentSandboxReleaseBounds,
): SandboxUseEffect<boolean> {
  return Effect.map(markReleasing({ ...bounds, sandboxName }), (rows) => rows.length > 0);
}

export function agentSandboxRelease(
  sandboxName: string,
): SandboxUseEffect<Option.Option<AgentSandboxRelease>> {
  return findRelease({ sandboxName });
}

export function settleAgentSandboxRelease(
  sandboxName: string,
  state: typeof AGENT_SANDBOX_STATE.LIVE | typeof AGENT_SANDBOX_STATE.RELEASED,
): SandboxUseEffect<void> {
  const settled = settleReleasing({ sandboxName, state });

  return state === AGENT_SANDBOX_STATE.RELEASED ? forgettingHolds(sandboxName, settled) : settled;
}

export function runningAgentSandboxesOf(
  organizationId: string,
  usedSince: Date,
): SandboxUseEffect<readonly RunningAgentSandbox[]> {
  return findRunningOfWorkspace({ organizationId, usedSince });
}

export function recordAgentSandboxPutAway(
  take: SessionSnapshotTake,
): SandboxUseEffect<SessionSnapshotTaken> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.tap(recordSessionSnapshotTaken(take), (saved) =>
        saved.claimed && saved.kept
          ? markDeletePending({ sandboxName: take.instanceId, at: take.at })
          : Effect.void,
      ),
    ),
  );
}

export function recordAgentSandboxDeleted(
  home: SandboxHome,
  sandboxName: string,
  at: Date,
): SandboxUseEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(
        clearDeletePending({ sandboxName }),
        recordSessionInstanceDeleted(home, sandboxName, at),
      ),
    ),
  );
}

export function deletePendingAgentSandboxes(
  home: SandboxHome,
  limit: number,
  only?: string,
): SandboxUseEffect<readonly DeletePendingAgentSandbox[]> {
  return findDeletePending({ ...home, limit, only });
}

export function agentSandboxStillDeletePending(sandboxName: string): SandboxUseEffect<boolean> {
  return Effect.map(findStillDeletePending({ sandboxName }), (rows) => rows.length > 0);
}

export function idleAgentSandboxes(
  home: SandboxHome,
  usedBy: Date,
  usedAfter: Date | undefined,
  bootingBy: Date,
  limit: number,
  providers: readonly SandboxProviderKey[],
  only?: string,
): SandboxUseEffect<readonly IdleAgentSandbox[]> {
  return findIdle({ ...home, usedBy, usedAfter, bootingBy, limit, providers, only });
}

export function pausedAgentSandboxesUnused(
  home: SandboxHome,
  unusedSince: Date,
  limit: number,
  only?: string,
): SandboxUseEffect<readonly IdleAgentSandbox[]> {
  return findPausedUnused({ ...home, unusedSince, limit, only });
}
