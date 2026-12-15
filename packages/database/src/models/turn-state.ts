import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { TurnFilesSummarySchema, type TurnFilesSummaryView } from "@repo/features/turn-files-wire";
import {
  SANDBOX_PROVIDER,
  TURN_OPEN,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_UNFINISHED,
  type TurnOrigin,
  type TurnStatus,
  type TurnTerminalStatus,
} from "@repo/wire";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentRunnerRecord } from "../schemas/agent-runner-record.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { TurnUsageColumnSchema } from "./columns.js";
import { keepTurnUsage } from "./conversation-usage.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";
import { switchPendingSql } from "./handed-switch.js";
import { QUIET_TASK_SUBJECT, quietTaskChecksArmed } from "./task-stalls.js";
import { startedTurn, unstartedTurn } from "./turn-standing.js";

type TurnStateEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const TurnOriginSchema = Schema.Literals(Object.values(TURN_ORIGIN));

const TurnStatusSchema = Schema.Literals(Object.values(TURN_STATUS));

const IdSchema = Schema.Struct({ id: Schema.String });

const persistentTurn = eq(turns.reasoningEffort, PERSISTENT_EFFORT.EFFORT);

function capOf(reasoningEffort: string | null): number {
  return reasoningEffort === PERSISTENT_EFFORT.EFFORT
    ? TURN_DEADLINE.PERSISTENT_QUIET_MS
    : TURN_DEADLINE.CAP_MS;
}

function capSince(at: Date, capMs: number): Date {
  return new Date(at.getTime() - capMs);
}

function capFromBefore(since: Date) {
  return or(lt(turns.capFrom, since), and(isNull(turns.capFrom), lt(turns.startedAt, since)));
}

function capFromSince(since: Date) {
  return or(gte(turns.capFrom, since), and(isNull(turns.capFrom), gte(turns.startedAt, since)));
}

function pastCapAt(at: Date) {
  return or(
    capFromBefore(capSince(at, TURN_DEADLINE.CAP_MS)),
    and(persistentTurn, capFromBefore(capSince(at, TURN_DEADLINE.PERSISTENT_QUIET_MS))),
    lt(turns.endsBy, at),
  );
}

function withinCapAt(at: Date) {
  return and(
    capFromSince(capSince(at, TURN_DEADLINE.CAP_MS)),
    or(
      isNull(turns.reasoningEffort),
      ne(turns.reasoningEffort, PERSISTENT_EFFORT.EFFORT),
      capFromSince(capSince(at, TURN_DEADLINE.PERSISTENT_QUIET_MS)),
    ),
    or(isNull(turns.endsBy), gte(turns.endsBy, at)),
  );
}

function lapsedAt(at: Date) {
  return and(
    inArray(turns.status, [...TURN_UNFINISHED]),
    or(lt(turns.leaseUntil, at), pastCapAt(at)),
  );
}

function lapsesAfter(deadline: number): number {
  return deadline + 1;
}

function armedTurnDeadline(turnId: string, deadline: Date) {
  return armDueCheck({
    kind: DUE_CHECK_KIND.TURN_DEADLINE,
    id: turnId,
    dueAt: lapsesAfter(deadline.getTime()),
  });
}

function pickupBy(queuedAt: Date): Date {
  return new Date(queuedAt.getTime() + TURN_DEADLINE.PICKUP_MS);
}

function progressBy(at: Date): Date {
  return new Date(at.getTime() + TURN_DEADLINE.PROGRESS_MS);
}

function capFromBy(at: Date) {
  return sql`case when ${turns.capFrom} > ${at.toISOString()}::timestamptz then ${at.toISOString()}::timestamptz else ${turns.capFrom} end`;
}

function unpaused(resumed: SQL, kept: SQLWrapper) {
  return sql`case when ${turns.status} = ${TURN_STATUS.PAUSED} then ${resumed} else ${kept} end`;
}

function stopBy(at: Date): Date {
  return new Date(at.getTime() + TURN_DEADLINE.STOP_MS);
}

const insertQueued = SqlSchema.void({
  Request: Schema.Struct({
    turnId: Schema.String,
    userId: Schema.String,
    conversationId: Schema.String,
    origin: TurnOriginSchema,
    runtimeTurnId: Schema.NullOr(Schema.String),
    model: Schema.NullOr(Schema.String),
    reasoningEffort: Schema.NullOr(Schema.String),
    promptHash: Schema.NullOr(Schema.String),
    toolSetHash: Schema.NullOr(Schema.String),
    queuedAt: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(turns).values({
        id: row.turnId,
        userId: row.userId,
        conversationId: row.conversationId,
        origin: row.origin,
        status: TURN_STATUS.QUEUED,
        runtimeTurnId: row.runtimeTurnId,
        model: row.model,
        reasoningEffort: row.reasoningEffort,
        promptHash: row.promptHash,
        toolSetHash: row.toolSetHash,
        queuedAt: row.queuedAt,
        leaseUntil: pickupBy(row.queuedAt),
      }),
    ),
});

const namedRun = SqlSchema.void({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    runtimeTurnId: Schema.NullOr(Schema.String),
    model: Schema.NullOr(Schema.String),
    reasoningEffort: Schema.NullOr(Schema.String),
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          runtimeTurnId: row.runtimeTurnId,
          model: row.model,
          reasoningEffort: row.reasoningEffort,
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            unstartedTurn(),
          ),
        ),
    ),
});

const insertStarted = SqlSchema.void({
  Request: Schema.Struct({
    turnId: Schema.String,
    userId: Schema.String,
    conversationId: Schema.String,
    origin: TurnOriginSchema,
    startedAt: Schema.Date,
    attempt: Schema.Number,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(turns).values({
        id: row.turnId,
        userId: row.userId,
        conversationId: row.conversationId,
        origin: row.origin,
        status: TURN_STATUS.RUNNING,
        queuedAt: row.startedAt,
        startedAt: row.startedAt,
        leaseUntil: progressBy(row.startedAt),
        attempt: row.attempt,
      }),
    ),
});

const startQueued = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    startedAt: Schema.Date,
    attempt: Schema.Number,
  }),
  Result: IdSchema,
  execute: (row) => {
    const until = progressBy(row.startedAt);

    return Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.RUNNING,
          startedAt: row.startedAt,
          waitsUntil: null,
          waitsOnDevice: false,
          leaseUntil: sql`case when ${turns.cancelRequestedAt} is null then ${until} else least(coalesce(${turns.leaseUntil}, ${until}), ${until}) end`,
          attempt: row.attempt,
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            unstartedTurn(),
          ),
        )
        .returning({ id: turns.id }),
    );
  },
});

const endOpen = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    attempt: Schema.Number,
    lapsedAt: Schema.NullOr(Schema.Date),
    status: TurnStatusSchema,
    settledAt: Schema.Date,
    failure: Schema.NullOr(Schema.String),
    failureDetail: Schema.NullOr(Schema.String),
    usage: Schema.NullOr(TurnUsageColumnSchema),
    responseIds: Schema.Array(Schema.String),
    files: Schema.NullOr(TurnFilesSummarySchema),
  }),
  Result: Schema.Struct({
    id: Schema.String,
    model: Schema.NullOr(Schema.String),
    fastRefused: Schema.Boolean,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: row.status,
          settledAt: row.settledAt,
          failure: row.failure,
          failureDetail: row.failureDetail,
          usage: row.usage,
          responseIds: [...row.responseIds],
          files: row.files,
          payer: sql`(select ${agentTable.payer} from ${agentTable} where ${agentTable.conversationId} = coalesce((select ${conversations.parentConversationId} from ${conversations} where ${conversations.id} = ${turns.conversationId}), ${turns.conversationId}))`,
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            inArray(turns.status, [...TURN_UNFINISHED]),
            eq(turns.attempt, row.attempt),
            row.lapsedAt === null ? undefined : lapsedAt(row.lapsedAt),
          ),
        )
        .returning({ id: turns.id, model: turns.model, fastRefused: turns.fastRefused }),
    ),
});

const pushDeadlines = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    attempt: Schema.Number,
    until: Schema.Date,
    before: Schema.Date,
    heardAt: Schema.NullOr(Schema.Date),
  }),
  Result: IdSchema,
  execute: (request) => {
    const until = request.until.toISOString();
    const before = request.before.toISOString();
    const renewing = lt(turns.leaseUntil, request.before);
    const heard = request.heardAt;

    const capBehind =
      heard === null
        ? undefined
        : and(
            persistentTurn,
            lt(
              sql`coalesce(${turns.capFrom}, ${turns.startedAt})`,
              new Date(heard.getTime() - TURN_DEADLINE.RENEW_AFTER_MS),
            ),
          );

    return Database.use((db) =>
      db
        .update(turns)
        .set({
          leaseUntil: sql`case when ${turns.leaseUntil} < ${before}::timestamptz then ${until}::timestamptz else ${turns.leaseUntil} end`,
          ...(heard === null
            ? undefined
            : {
                capFrom: sql`case when ${persistentTurn} then greatest(coalesce(${turns.capFrom}, ${heard.toISOString()}::timestamptz), ${heard.toISOString()}::timestamptz) else ${turns.capFrom} end`,
              }),
        })
        .where(
          and(
            eq(turns.conversationId, request.conversationId),
            eq(turns.status, TURN_STATUS.RUNNING),
            eq(turns.attempt, request.attempt),
            isNull(turns.cancelRequestedAt),
            capBehind === undefined ? renewing : or(renewing, capBehind),
          ),
        )
        .returning({ id: turns.id }),
    );
  },
});

const stampStop = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    at: Schema.Date,
    key: Schema.NullOr(Schema.String),
    by: Schema.NullOr(Schema.String),
  }),
  Result: IdSchema,
  execute: (row) => {
    const until = stopBy(row.at);

    return Database.use((db) =>
      db
        .update(turns)
        .set({
          cancelRequestedAt: row.at,
          cancelRequestKey: row.key,
          cancelRequestedBy: row.by,
          leaseUntil: sql`least(coalesce(${turns.leaseUntil}, ${until}), ${until})`,
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    );
  },
});

const deleteQueued = SqlSchema.void({
  Request: Schema.Struct({ turnId: Schema.String, conversationId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .delete(turns)
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            unstartedTurn(),
          ),
        ),
    ),
});

const settleKept = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String }),
  execute: ({ conversationId, turnId }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.SETTLED,
          settledAt: sql`now()`,
          cancelRequestedAt: null,
          cancelRequestKey: null,
          cancelRequestedBy: null,
          failure: null,
          failureDetail: null,
        })
        .where(and(eq(turns.conversationId, conversationId), eq(turns.id, turnId))),
    ),
});

const findJoinable = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, at: Schema.Date }),
  Result: Schema.Struct({ ...IdSchema.fields, waitsOnDevice: Schema.Boolean }),
  execute: ({ conversationId, at }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id, waitsOnDevice: turns.waitsOnDevice })
        .from(turns)
        .where(
          and(
            eq(turns.conversationId, conversationId),
            inArray(turns.status, [...TURN_UNFINISHED]),
            isNull(turns.cancelRequestedAt),
            or(isNull(turns.leaseUntil), gte(turns.leaseUntil, at)),
            or(isNull(turns.startedAt), withinCapAt(at)),
          ),
        )
        .orderBy(desc(turns.queuedAt), desc(turns.id))
        .limit(1),
    ),
});

const findStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({
    conversationId: Schema.String,
    statuses: Schema.Array(Schema.Literals(TURN_UNFINISHED)),
  }),
  Result: IdSchema,
  execute: ({ conversationId, statuses }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), inArray(turns.status, [...statuses])))
        .limit(1),
    ),
});

const findQueued = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: IdSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), unstartedTurn()))
        .orderBy(asc(turns.queuedAt), asc(turns.id))
        .limit(1),
    ),
});

const findQueuedInWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, at: Schema.Date }),
  Result: IdSchema,
  execute: ({ organizationId, at }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            ne(agentTable.machine, AGENT_MACHINE.DEVICE),
            eq(turns.status, TURN_STATUS.QUEUED),
            gte(turns.leaseUntil, at),
            isNull(turns.cancelRequestedAt),
            isNull(turns.waitsUntil),
          ),
        )
        .limit(1),
    ),
});

const findStatus = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String }),
  Result: Schema.Struct({ status: TurnStatusSchema }),
  execute: ({ conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ status: turns.status })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), eq(turns.id, turnId))),
    ),
});

const findAwaitingPickup = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.String,
  }),
  Result: IdSchema,
  execute: ({ userId, conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(
          and(
            eq(turns.userId, userId),
            eq(turns.conversationId, conversationId),
            eq(turns.id, turnId),
            unstartedTurn(),
          ),
        ),
    ),
});

const AwaitingRunnerSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
  turnId: Schema.String,
});

const findAwaitingRunner = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, at: Schema.Date, limit: Schema.Int }),
  Result: AwaitingRunnerSchema,
  execute: ({ before, at, limit }) =>
    Database.use((db) =>
      db
        .select({
          userId: turns.userId,
          conversationId: turns.conversationId,
          turnId: turns.id,
        })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(turns.status, TURN_STATUS.QUEUED),
            isNotNull(turns.userId),
            lt(turns.queuedAt, before),
            gte(turns.leaseUntil, at),
            isNull(turns.waitsUntil),
            eq(turns.waitsOnDevice, false),
          ),
        )
        .orderBy(asc(turns.queuedAt), asc(turns.id))
        .limit(limit),
    ),
});

const findAwaitedByLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  Result: Schema.Struct({ turnId: Schema.String }),
  execute: ({ conversationId, clientId }) =>
    Database.use((db) =>
      db
        .select({ turnId: sql<string>`${messages.awaitsTurnId}` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.clientId, clientId),
            isNotNull(messages.awaitsTurnId),
          ),
        ),
    ),
});

const findUntaken = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, turnId: Schema.String }),
  Result: IdSchema,
  execute: ({ conversationId, turnId }) =>
    Database.use((db) =>
      db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.awaitsTurnId, turnId),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
          ),
        ),
    ),
});

const pointLines = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    ids: Schema.Array(Schema.String),
    turnId: Schema.NullOr(Schema.String),
  }),
  execute: ({ conversationId, ids, turnId }) =>
    Database.use((db) =>
      db
        .update(messages)
        .set({ awaitsTurnId: turnId })
        .where(and(eq(messages.conversationId, conversationId), inArray(messages.id, [...ids]))),
    ),
});

const moveRunning = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    attempt: Schema.Number,
    at: Schema.Date,
  }),
  Result: IdSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.RUNNING,
          waitsUntil: unpaused(sql`null`, turns.waitsUntil),
          capFrom: unpaused(capFromBy(row.at), turns.capFrom),
          attempt: row.attempt,
          leaseUntil: progressBy(row.at),
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            startedTurn(),
            lt(turns.attempt, row.attempt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const holdRunning = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    until: Schema.Date,
    onCap: Schema.Boolean,
  }),
  Result: IdSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.PAUSED,
          waitsUntil: row.until,
          waitsOnCap: row.onCap,
          capFrom: row.until,
          leaseUntil: new Date(row.until.getTime() + TURN_DEADLINE.PROGRESS_MS),
        })
        .where(
          and(
            eq(turns.id, row.turnId),
            eq(turns.conversationId, row.conversationId),
            startedTurn(),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const holdQueued = SqlSchema.findAll({
  Request: Schema.Struct({
    conversationId: Schema.String,
    until: Schema.Date,
    pickupWithinMs: Schema.Number,
    onCap: Schema.Boolean,
  }),
  Result: IdSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.PAUSED,
          waitsUntil: row.until,
          waitsOnCap: row.onCap,
          waitsOnDevice: false,
          leaseUntil: new Date(row.until.getTime() + row.pickupWithinMs),
        })
        .where(
          and(
            eq(turns.conversationId, row.conversationId),
            unstartedTurn(),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const holdQueuedForDevice = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, until: Schema.Date }),
  Result: IdSchema,
  execute: ({ conversationId, until }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.PAUSED,
          waitsUntil: until,
          waitsOnCap: false,
          waitsOnDevice: true,
          leaseUntil: until,
        })
        .where(
          and(
            eq(turns.conversationId, conversationId),
            unstartedTurn(),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const findPausedTurns = SqlSchema.findAll({
  Request: Schema.String,
  Result: IdSchema,
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), eq(turns.status, TURN_STATUS.PAUSED))),
    ),
});

const releaseFromDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    turnId: Schema.String,
    conversationId: Schema.String,
    now: Schema.Date,
    until: Schema.Date,
  }),
  Result: IdSchema,
  execute: ({ turnId, conversationId, now, until }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          status: TURN_STATUS.QUEUED,
          waitsUntil: unpaused(sql`null`, turns.waitsUntil),
          waitsOnDevice: false,
          leaseUntil: until,
        })
        .where(
          and(
            eq(turns.id, turnId),
            eq(turns.conversationId, conversationId),
            unstartedTurn(),
            eq(turns.waitsOnDevice, true),
            gt(turns.leaseUntil, now),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const findWaitingOnDevice = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: AwaitingRunnerSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({
          userId: turns.userId,
          conversationId: turns.conversationId,
          turnId: turns.id,
        })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(agentTable.userId, userId),
            eq(agentTable.deviceId, deviceId),
            isNull(agentTable.archivedAt),
            unstartedTurn(),
            eq(turns.waitsOnDevice, true),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
});

const WaitedTurnSchema = Schema.Struct({
  ...AwaitingRunnerSchema.fields,
  status: TurnStatusSchema,
});

const RESUMED_STATUS = sql<TurnStatus>`case when ${turns.startedAt} is null then ${TURN_STATUS.QUEUED} else ${TURN_STATUS.RUNNING} end`;

function waitingTurn() {
  return and(
    inArray(turns.status, [...TURN_UNFINISHED]),
    isNotNull(turns.waitsUntil),
    or(ne(turns.status, TURN_STATUS.PAUSED), eq(turns.waitsOnDevice, false)),
    isNull(turns.cancelRequestedAt),
  );
}

const findWaitedTurn = SqlSchema.findOneOption({
  Request: Schema.Struct({ turnId: Schema.String }),
  Result: Schema.Struct({ waitsUntil: Schema.Date }),
  execute: ({ turnId }) =>
    Database.use((db) =>
      db
        .select({ waitsUntil: sql<Date>`${turns.waitsUntil}`.mapWith(turns.waitsUntil) })
        .from(turns)
        .where(and(eq(turns.id, turnId), waitingTurn())),
    ),
});

const SettledTurnRowSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
  status: TurnStatusSchema,
  failure: Schema.NullOr(Schema.String),
  failureDetail: Schema.NullOr(Schema.String),
  queuedAt: Schema.Date,
  startedAt: Schema.NullOr(Schema.Date),
  settledAt: Schema.Date,
  switchPending: Schema.Boolean,
});

const findSettledTurn = SqlSchema.findOneOption({
  Request: Schema.Struct({ turnId: Schema.String }),
  Result: SettledTurnRowSchema,
  execute: ({ turnId }) =>
    Database.use((db) =>
      db
        .select({
          userId: turns.userId,
          conversationId: turns.conversationId,
          status: turns.status,
          failure: turns.failure,
          failureDetail: turns.failureDetail,
          queuedAt: turns.queuedAt,
          startedAt: turns.startedAt,
          settledAt: sql<Date>`${turns.settledAt}`.mapWith(turns.settledAt),
          switchPending: switchPendingSql,
        })
        .from(turns)
        .innerJoin(conversations, eq(conversations.id, turns.conversationId))
        .where(and(eq(turns.id, turnId), isNotNull(turns.settledAt), isNotNull(turns.userId))),
    ),
});

const releaseWaitedOne = SqlSchema.findOneOption({
  Request: Schema.Struct({
    turnId: Schema.String,
    at: Schema.Date,
    relaunches: Schema.Boolean,
  }),
  Result: WaitedTurnSchema,
  execute: ({ turnId, at, relaunches }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({ status: RESUMED_STATUS, waitsUntil: null })
        .where(
          and(
            eq(turns.id, turnId),
            waitingTurn(),
            isNotNull(turns.userId),
            relaunches ? undefined : isNull(turns.startedAt),
            lte(turns.waitsUntil, at),
          ),
        )
        .returning({
          userId: turns.userId,
          conversationId: turns.conversationId,
          turnId: turns.id,
          status: turns.status,
        }),
    ),
});

const findOverdueWaited = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ turnId: Schema.String, waitsUntil: Schema.Date }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .select({
          turnId: turns.id,
          waitsUntil: sql<Date>`${turns.waitsUntil}`.mapWith(turns.waitsUntil),
        })
        .from(turns)
        .where(and(waitingTurn(), lt(turns.waitsUntil, before)))
        .orderBy(asc(turns.waitsUntil), asc(turns.id))
        .limit(limit),
    ),
});

const pushQueued = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, until: Schema.Date }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({ leaseUntil: row.until })
        .where(
          and(
            eq(turns.conversationId, row.conversationId),
            unstartedTurn(),
            isNull(turns.cancelRequestedAt),
            lt(turns.leaseUntil, row.until),
          ),
        ),
    ),
});

function releasedEarlyAt(at: Date) {
  return {
    status: RESUMED_STATUS,
    waitsUntil: null,
    capFrom: capFromBy(at),
    leaseUntil: sql`case when ${turns.startedAt} is not null then ${progressBy(at).toISOString()}::timestamptz else ${turns.leaseUntil} end`,
  };
}

const releaseConversationWaits = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String, at: Schema.Date }),
  Result: WaitedTurnSchema,
  execute: ({ userId, conversationId, at }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set(releasedEarlyAt(at))
        .where(
          and(eq(turns.userId, userId), eq(turns.conversationId, conversationId), waitingTurn()),
        )
        .returning({
          userId: turns.userId,
          conversationId: turns.conversationId,
          turnId: turns.id,
          status: turns.status,
        }),
    ),
});

const releasePlanWaits = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, at: Schema.Date }),
  Result: WaitedTurnSchema,
  execute: ({ userId, at }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set(releasedEarlyAt(at))
        .where(
          and(
            waitingTurn(),
            inArray(
              turns.conversationId,
              db
                .select({ id: agentTable.conversationId })
                .from(agentTable)
                .where(
                  and(
                    eq(agentTable.userId, userId),
                    eq(agentTable.payer, AGENT_PAYER.CHATGPT_SUBSCRIPTION),
                  ),
                ),
            ),
          ),
        )
        .returning({
          userId: turns.userId,
          conversationId: turns.conversationId,
          turnId: turns.id,
          status: turns.status,
        }),
    ),
});

const LapsedTurnSchema = Schema.Struct({
  id: Schema.String,
  status: TurnStatusSchema,
  attempt: Schema.Number,
  startedAt: Schema.NullOr(Schema.Date),
  capFrom: Schema.NullOr(Schema.Date),
  endsBy: Schema.NullOr(Schema.Date),
  cancelRequestedAt: Schema.NullOr(Schema.Date),
  leaseUntil: Schema.Date,
  reasoningEffort: Schema.NullOr(Schema.String),
});

const findLapsed = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, at: Schema.Date }),
  Result: LapsedTurnSchema,
  execute: ({ conversationId, at }) =>
    Database.use((db) =>
      db
        .select({
          id: turns.id,
          status: turns.status,
          attempt: turns.attempt,
          startedAt: turns.startedAt,
          capFrom: turns.capFrom,
          endsBy: turns.endsBy,
          cancelRequestedAt: turns.cancelRequestedAt,
          leaseUntil: turns.leaseUntil,
          reasoningEffort: turns.reasoningEffort,
        })
        .from(turns)
        .where(and(eq(turns.conversationId, conversationId), lapsedAt(at)))
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
});

const LapsedAgentSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  machine: Schema.Literals(Object.values(AGENT_MACHINE)),
  deviceId: Schema.NullOr(Schema.String),
});

const AGENT_OF_TURN_COLUMNS = {
  id: agentTable.id,
  userId: agentTable.userId,
  conversationId: agentTable.conversationId,
  machine: agentTable.machine,
  deviceId: agentTable.deviceId,
};

const TURN_DUE_COLUMNS = {
  startedAt: turns.startedAt,
  capFrom: turns.capFrom,
  endsBy: turns.endsBy,
  reasoningEffort: turns.reasoningEffort,
  leaseUntil: turns.leaseUntil,
};

const TurnDueSchema = Schema.Struct({
  startedAt: Schema.NullOr(Schema.Date),
  capFrom: Schema.NullOr(Schema.Date),
  endsBy: Schema.NullOr(Schema.Date),
  reasoningEffort: Schema.NullOr(Schema.String),
  leaseUntil: Schema.Date,
});

const findOpenTurnDeadline = SqlSchema.findOneOption({
  Request: Schema.Struct({ turnId: Schema.String }),
  Result: Schema.Struct({ ...TurnDueSchema.fields, agent: LapsedAgentSchema }),
  execute: ({ turnId }) =>
    Database.use((db) =>
      db
        .select({ ...TURN_DUE_COLUMNS, agent: AGENT_OF_TURN_COLUMNS })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            eq(turns.id, turnId),
            isNotNull(agentTable.userId),
            inArray(turns.status, [...TURN_UNFINISHED]),
            isNotNull(turns.leaseUntil),
          ),
        ),
    ),
});

const findOverdueTurns = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ id: Schema.String, ...TurnDueSchema.fields }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .select({ id: turns.id, ...TURN_DUE_COLUMNS })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(lapsedAt(before))
        .orderBy(asc(turns.leaseUntil))
        .limit(limit),
    ),
});

const findRunningDeadline = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String, at: Schema.Date }),
  Result: Schema.Struct({ leaseUntil: Schema.Date }),
  execute: ({ userId, conversationId, at }) =>
    Database.use((db) =>
      db
        .select({ leaseUntil: turns.leaseUntil })
        .from(turns)
        .where(
          and(
            eq(turns.userId, userId),
            eq(turns.conversationId, conversationId),
            startedTurn(),
            gt(turns.leaseUntil, at),
          ),
        )
        .orderBy(desc(turns.leaseUntil))
        .limit(1),
    ),
});

const findUnendedPersistentSandboxes = SqlSchema.findAll({
  Request: Schema.Struct({ at: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({
    turnId: Schema.String,
    sandboxName: Schema.String,
    agentId: Schema.String,
  }),
  execute: ({ at, limit }) =>
    Database.use((db) =>
      db
        .selectDistinct({
          turnId: turns.id,
          sandboxName: agentRunnerRecord.sandboxName,
          agentId: agentRunnerRecord.agentId,
        })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .innerJoin(
          agentRunnerRecord,
          and(
            eq(agentRunnerRecord.userId, agentTable.userId),
            eq(agentRunnerRecord.agentId, agentTable.id),
          ),
        )
        .where(
          and(
            startedTurn(),
            persistentTurn,
            isNull(turns.endsBy),
            isNull(turns.cancelRequestedAt),
            gt(turns.leaseUntil, at),
            eq(agentTable.machine, AGENT_MACHINE.VERCEL),
            isNotNull(agentRunnerRecord.sandboxSessionId),
          ),
        )
        .limit(limit),
    ),
});

const setEndsBy = SqlSchema.findAll({
  Request: Schema.Struct({ turnId: Schema.String, by: Schema.Date }),
  Result: IdSchema,
  execute: ({ turnId, by }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({ endsBy: by })
        .where(
          and(
            eq(turns.id, turnId),
            startedTurn(),
            persistentTurn,
            isNull(turns.endsBy),
            isNull(turns.cancelRequestedAt),
          ),
        )
        .returning({ id: turns.id }),
    ),
});

const findRunningSandboxes = SqlSchema.findAll({
  Request: Schema.Struct({ at: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ sandboxName: Schema.String, agentId: Schema.String }),
  execute: ({ at, limit }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentRunnerRecord.sandboxName, agentId: agentRunnerRecord.agentId })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .innerJoin(
          agentRunnerRecord,
          and(
            eq(agentRunnerRecord.userId, agentTable.userId),
            eq(agentRunnerRecord.agentId, agentTable.id),
          ),
        )
        .where(
          and(
            startedTurn(),
            gt(turns.leaseUntil, at),
            or(
              eq(agentTable.machine, AGENT_MACHINE.VERCEL),
              eq(agentTable.sandboxProvider, SANDBOX_PROVIDER.HOST),
            ),
            isNotNull(agentRunnerRecord.sandboxSessionId),
          ),
        )
        .groupBy(agentRunnerRecord.sandboxName, agentRunnerRecord.agentId)
        .orderBy(sql`random()`)
        .limit(limit),
    ),
});

export interface TurnTarget {
  readonly userId: string;
  readonly conversationId: string;
}

export interface AwaitedTurn {
  readonly turnId: string;
  readonly queued: boolean;
  readonly waitsOnDevice: boolean;
}

export function awaitedTurn(
  target: TurnTarget,
  now: Date,
  mint: () => string,
): TurnStateEffect<AwaitedTurn> {
  return Effect.gen(function* () {
    const open = yield* findJoinable({ conversationId: target.conversationId, at: now });

    if (Option.isSome(open)) {
      return { turnId: open.value.id, queued: false, waitsOnDevice: open.value.waitsOnDevice };
    }

    const turnId = mint();
    yield* insertQueued({
      turnId,
      userId: target.userId,
      conversationId: target.conversationId,
      origin: TURN_ORIGIN.TYPED,
      runtimeTurnId: null,
      model: null,
      reasoningEffort: null,
      promptHash: null,
      toolSetHash: null,
      queuedAt: now,
    });
    yield* armedTurnDeadline(turnId, pickupBy(now));

    return { turnId, queued: true, waitsOnDevice: false };
  });
}

export interface TurnQueueing {
  readonly turnId: string;
  readonly origin: TurnOrigin;
  readonly runtimeTurnId: string | null;
  readonly model: string | null;
  readonly reasoningEffort: string | null;
  readonly promptHash: string | null;
  readonly toolSetHash: string | null;
}

export function queueTurn(
  target: TurnTarget,
  queueing: TurnQueueing,
  now: Date,
  standing: boolean,
): TurnStateEffect<void> {
  if (standing) {
    return namedRun({
      turnId: queueing.turnId,
      conversationId: target.conversationId,
      runtimeTurnId: queueing.runtimeTurnId,
      model: queueing.model,
      reasoningEffort: queueing.reasoningEffort,
    });
  }

  return Effect.andThen(
    insertQueued({ ...queueing, ...target, queuedAt: now }),
    armedTurnDeadline(queueing.turnId, pickupBy(now)),
  );
}

export function startTurn(
  target: TurnTarget,
  start: {
    readonly turnId: string;
    readonly origin: TurnOrigin;
    readonly attempt: number;
    readonly at: Date;
  },
  standing: Option.Option<{ readonly status: string }>,
): TurnStateEffect<boolean> {
  return Effect.gen(function* () {
    if (Option.isNone(standing)) {
      yield* insertStarted({
        turnId: start.turnId,
        userId: target.userId,
        conversationId: target.conversationId,
        origin: start.origin,
        startedAt: start.at,
        attempt: start.attempt,
      });
      yield* armedTurnDeadline(start.turnId, progressBy(start.at));

      return true;
    }

    if (
      standing.value.status !== TURN_STATUS.QUEUED &&
      standing.value.status !== TURN_STATUS.PAUSED
    ) {
      return false;
    }

    const started = yield* startQueued({
      turnId: start.turnId,
      conversationId: target.conversationId,
      startedAt: start.at,
      attempt: start.attempt,
    });

    if (started.length === 0) return false;
    yield* armedTurnDeadline(start.turnId, progressBy(start.at));

    return true;
  });
}

export interface TurnEnd {
  readonly turnId: string;
  readonly attempt: number;
  readonly lapsedAt: Date | null;
  readonly status: TurnTerminalStatus;
  readonly settledAt: Date;
  readonly failure: string | null;
  readonly failureDetail: string | null;
  readonly usage: typeof TurnUsageColumnSchema.Type | null;
  readonly responseIds: readonly string[];
  readonly files: TurnFilesSummaryView | null;
}

export function endTurn(target: TurnTarget, end: TurnEnd): TurnStateEffect<boolean> {
  return Effect.gen(function* () {
    const [ended] = yield* endOpen({ ...end, conversationId: target.conversationId });

    if (ended === undefined) return false;

    if (end.usage !== null) yield* keepTurnUsage(target, { ...ended, usage: end.usage });

    return true;
  });
}

export function requeueUntaken(
  target: TurnTarget,
  endedTurnId: string,
  now: Date,
  mint: () => string,
): TurnStateEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const left = yield* findUntaken({ conversationId: target.conversationId, turnId: endedTurnId });

    if (left.length === 0) return Option.none();
    const awaited = yield* awaitedTurn(target, now, mint);
    yield* pointLines({
      conversationId: target.conversationId,
      ids: left.map((line) => line.id),
      turnId: awaited.turnId,
    });

    return Option.some(awaited.turnId);
  });
}

export function awaitTurn(
  conversationId: string,
  lineIds: readonly string[],
  turnId: string | null,
): TurnStateEffect<void> {
  return lineIds.length === 0 ? Effect.void : pointLines({ conversationId, ids: lineIds, turnId });
}

export function dropAwaitingNothing(
  target: TurnTarget,
  turnIds: readonly string[],
): TurnStateEffect<void> {
  return Effect.forEach(
    turnIds,
    (turnId) =>
      Effect.gen(function* () {
        const left = yield* findUntaken({ conversationId: target.conversationId, turnId });

        if (left.length === 0)
          yield* deleteQueued({ turnId, conversationId: target.conversationId });
      }),
    { discard: true },
  ).pipe(
    Effect.andThen(
      turnIds.length === 0
        ? Effect.void
        : quietTaskChecksArmed(QUIET_TASK_SUBJECT.CONVERSATION, target.conversationId),
    ),
  );
}

export function stopTurn(
  target: TurnTarget,
  stop: {
    readonly turnId: string;
    readonly at: Date;
    readonly key: string | null;
    readonly by: string | null;
  },
): TurnStateEffect<boolean> {
  return Effect.gen(function* () {
    const stamped = yield* stampStop({ ...stop, conversationId: target.conversationId });

    if (stamped.length === 0) return false;
    yield* armedTurnDeadline(stop.turnId, stopBy(stop.at));

    return true;
  });
}

export function progressTurns(
  conversationId: string,
  attempt: number,
  now: number,
  heard = false,
): TurnStateEffect<number> {
  return Effect.map(
    pushDeadlines({
      conversationId,
      attempt,
      until: new Date(now + TURN_DEADLINE.PROGRESS_MS),
      before: new Date(now + TURN_DEADLINE.PROGRESS_MS - TURN_DEADLINE.RENEW_AFTER_MS),
      heardAt: heard ? new Date(now) : null,
    }),
    (rows) => rows.length,
  );
}

export function hasOpenTurn(conversationId: string): TurnStateEffect<boolean> {
  return Effect.map(findStanding({ conversationId, statuses: TURN_UNFINISHED }), Option.isSome);
}

export function hasTurnAtWork(conversationId: string): TurnStateEffect<boolean> {
  return Effect.map(findStanding({ conversationId, statuses: TURN_OPEN }), Option.isSome);
}

export function workspaceTurnQueued(organizationId: string, at: Date): TurnStateEffect<boolean> {
  return Effect.map(findQueuedInWorkspace({ organizationId, at }), Option.isSome);
}

export function queuedTurnOf(conversationId: string): TurnStateEffect<Option.Option<string>> {
  return Effect.map(
    findQueued({ conversationId }),
    Option.map((row) => row.id),
  );
}

export function turnAwaitedByLine(
  conversationId: string,
  clientId: string,
): TurnStateEffect<Option.Option<string>> {
  return Effect.map(
    findAwaitedByLine({ conversationId, clientId }),
    Option.map((row) => row.turnId),
  );
}

export function turnStatusOf(
  conversationId: string,
  turnId: string,
): TurnStateEffect<Option.Option<TurnStatus>> {
  return Effect.map(
    findStatus({ conversationId, turnId }),
    Option.map((row) => row.status),
  );
}

export function turnAwaitsPickup(turn: {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
}): TurnStateEffect<boolean> {
  return Effect.map(findAwaitingPickup(turn), Option.isSome);
}

export type AwaitingRunner = typeof AwaitingRunnerSchema.Type;

export function turnsAwaitingRunner(
  before: Date,
  at: Date,
  limit: number,
): TurnStateEffect<readonly AwaitingRunner[]> {
  return findAwaitingRunner({ before, at, limit });
}

export function supersededTurns(
  db: ScopedDatabase,
  launch: number,
): TurnStateEffect<readonly string[]> {
  return Effect.map(
    db.selectTurns({ id: turns.id }, and(startedTurn(), lt(turns.attempt, launch))),
    (rows) => rows.map((row) => row.id),
  );
}

export function carryTurn(
  target: TurnTarget,
  carry: { readonly turnId: string; readonly attempt: number; readonly at: Date },
): TurnStateEffect<boolean> {
  return Effect.map(
    moveRunning({ ...carry, conversationId: target.conversationId }),
    (moved) => moved.length > 0,
  );
}

const waitsArmed = (held: readonly { readonly id: string }[], until: Date) =>
  Effect.as(
    Effect.forEach(
      held,
      (row) =>
        armDueCheck({ kind: DUE_CHECK_KIND.WAITED_TURN, id: row.id, dueAt: until.getTime() }),
      { discard: true },
    ),
    held.map((row) => row.id),
  );

export function pausedTurnIds(conversationId: string): TurnStateEffect<readonly string[]> {
  return Effect.map(findPausedTurns(conversationId), (rows) => rows.map((row) => row.id));
}

export interface TurnHold {
  readonly turnId: string;
  readonly until: Date;
  readonly onCap?: boolean | undefined;
}

export function holdTurn(target: TurnTarget, hold: TurnHold): TurnStateEffect<boolean> {
  return holdRunning({
    turnId: hold.turnId,
    until: hold.until,
    onCap: hold.onCap === true,
    conversationId: target.conversationId,
  }).pipe(
    Effect.flatMap((held) => waitsArmed(held, hold.until)),
    Effect.map((held) => held.length > 0),
  );
}

export function holdQueuedTurns(
  target: TurnTarget,
  until: Date,
  pickupWithinMs: number,
  onCap = false,
): TurnStateEffect<readonly string[]> {
  return Effect.flatMap(
    holdQueued({ conversationId: target.conversationId, until, pickupWithinMs, onCap }),
    (held) => waitsArmed(held, until),
  );
}

export function holdQueuedTurnsForDevice(
  target: TurnTarget,
  now: Date,
): TurnStateEffect<readonly string[]> {
  return Effect.map(
    holdQueuedForDevice({
      conversationId: target.conversationId,
      until: new Date(now.getTime() + TURN_DEADLINE.DEVICE_WAIT_MS),
    }),
    (held) => held.map((row) => row.id),
  );
}

export function releaseTurnFromDevice(
  target: TurnTarget,
  turnId: string,
  now: Date,
): TurnStateEffect<boolean> {
  const until = pickupBy(now);

  return releaseFromDevice({ turnId, conversationId: target.conversationId, now, until }).pipe(
    Effect.tap((released) =>
      released.length === 0 ? Effect.void : armedTurnDeadline(turnId, until),
    ),
    Effect.map((released) => released.length > 0),
  );
}

export function turnsWaitingOnDevice(
  userId: string,
  deviceId: string,
): TurnStateEffect<readonly AwaitingRunner[]> {
  return findWaitingOnDevice({ userId, deviceId });
}

export function pushQueuedPickup(target: TurnTarget, until: Date): TurnStateEffect<void> {
  return pushQueued({ conversationId: target.conversationId, until });
}

export type WaitedTurn = typeof WaitedTurnSchema.Type;

export function waitedTurnOf(
  turnId: string,
): TurnStateEffect<Option.Option<{ readonly waitsUntil: Date }>> {
  return findWaitedTurn({ turnId });
}

export interface SettledTurnRead {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly status: TurnStatus;
  readonly failure: string | null;
  readonly failureDetail: string | null;
  readonly ranMs: number;
  readonly switchPending: boolean;
}

export function settledTurnOf(turnId: string): TurnStateEffect<Option.Option<SettledTurnRead>> {
  return Effect.map(
    findSettledTurn({ turnId }),
    Option.map((row) => ({
      userId: row.userId,
      conversationId: row.conversationId,
      turnId,
      status: row.status,
      failure: row.failure,
      failureDetail: row.failureDetail,
      ranMs: Math.max(0, row.settledAt.getTime() - (row.startedAt ?? row.queuedAt).getTime()),
      switchPending: row.switchPending,
    })),
  );
}

export function releaseWaitedTurn(
  turnId: string,
  at: Date,
  relaunches: boolean,
): TurnStateEffect<Option.Option<WaitedTurn>> {
  return releaseWaitedOne({ turnId, at, relaunches });
}

export function overdueWaitedTurns(
  before: Date,
  limit: number,
): TurnStateEffect<readonly { readonly turnId: string; readonly waitsUntil: Date }[]> {
  return findOverdueWaited({ before, limit });
}

const releasedDeadlinesArmed = (released: readonly WaitedTurn[], at: Date) =>
  Effect.forEach(
    released.filter((turn) => turn.status === TURN_STATUS.RUNNING),
    (turn) => armedTurnDeadline(turn.turnId, progressBy(at)),
    { discard: true },
  );

export function releasePlanWaitedTurns(
  userId: string,
  at: Date,
): TurnStateEffect<readonly WaitedTurn[]> {
  return Effect.tap(releasePlanWaits({ userId, at }), (released) =>
    releasedDeadlinesArmed(released, at),
  );
}

export function releaseConversationWaitedTurns(
  { userId, conversationId }: TurnTarget,
  at: Date,
): TurnStateEffect<readonly WaitedTurn[]> {
  return Effect.tap(releaseConversationWaits({ userId, conversationId, at }), (released) =>
    releasedDeadlinesArmed(released, at),
  );
}

export function settleKeptTurn(conversationId: string, turnId: string): TurnStateEffect<void> {
  return settleKept({ conversationId, turnId });
}

export type LapsedTurn = typeof LapsedTurnSchema.Type;

export function lapsedTurnsOf(
  conversationId: string,
  at: Date,
): TurnStateEffect<readonly LapsedTurn[]> {
  return findLapsed({ conversationId, at });
}

type TurnCap = Pick<LapsedTurn, "startedAt" | "capFrom" | "reasoningEffort">;

export function pastCap(turn: TurnCap, at: Date): boolean {
  const from = turn.capFrom ?? turn.startedAt;

  return from !== null && at.getTime() - from.getTime() > capOf(turn.reasoningEffort);
}

export function pastEnd(turn: Pick<LapsedTurn, "endsBy">, at: Date): boolean {
  return turn.endsBy !== null && at.getTime() > turn.endsBy.getTime();
}

function lapsedSince(turn: TurnCap & Pick<LapsedTurn, "endsBy" | "leaseUntil">): number {
  const from = turn.capFrom ?? turn.startedAt;

  return Math.min(
    turn.leaseUntil.getTime(),
    from === null ? Infinity : from.getTime() + capOf(turn.reasoningEffort),
    turn.endsBy === null ? Infinity : turn.endsBy.getTime(),
  );
}

export function unendedPersistentTurnSandboxes(
  at: Date,
  limit: number,
): TurnStateEffect<
  ReadonlyArray<{ readonly turnId: string; readonly sandboxName: string; readonly agentId: string }>
> {
  return findUnendedPersistentSandboxes({ at, limit });
}

export function endPersistentTurnBy(turnId: string, by: Date): TurnStateEffect<boolean> {
  return Effect.gen(function* () {
    const set = yield* setEndsBy({ turnId, by });

    if (set.length === 0) return false;
    yield* armedTurnDeadline(turnId, by);

    return true;
  });
}

export function runningTurnSandboxes(
  at: Date,
  limit: number,
): TurnStateEffect<ReadonlyArray<{ readonly sandboxName: string; readonly agentId: string }>> {
  return findRunningSandboxes({ at, limit });
}

export function runningTurnDeadline(
  target: { readonly userId: string; readonly conversationId: string },
  at: Date,
): TurnStateEffect<Option.Option<Date>> {
  return Effect.map(
    findRunningDeadline({ ...target, at }),
    Option.map((row) => row.leaseUntil),
  );
}

export interface OpenTurnDeadline {
  readonly agent: LapsedAgent;
  readonly dueAt: number;
}

export function openTurnDeadline(turnId: string): TurnStateEffect<Option.Option<OpenTurnDeadline>> {
  return Effect.map(
    findOpenTurnDeadline({ turnId }),
    Option.map((row) => ({ agent: row.agent, dueAt: lapsesAfter(lapsedSince(row)) })),
  );
}

export function overdueTurnDeadlines(
  before: Date,
  limit: number,
): TurnStateEffect<readonly { readonly id: string; readonly dueAt: number }[]> {
  return Effect.map(findOverdueTurns({ before, limit }), (rows) =>
    rows.map((row) => ({ id: row.id, dueAt: lapsesAfter(lapsedSince(row)) })),
  );
}

type LapsedAgent = typeof LapsedAgentSchema.Type;
