import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  isUuid,
  TURN_OPEN,
  TURN_STATUS,
  TURN_UNFINISHED,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Cause, DateTime, Duration, Effect, Option, Predicate, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { isSqlError, type SqlError } from "effect/sql/SqlError";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentRunnerRecord } from "../schemas/agent-runner-record.js";
import { type RunnerLineFile, runnerLine } from "../schemas/runner-line.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { agentAtWork, startedTurn } from "./turn-standing.js";
import { agentReachableBy } from "./workspace-store.js";

type RunnerLineEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const RUNNER_LINE_EXPIRY = Duration.days(1);

const RUNNER_LINE_PRUNE = {
  DONE_FOR: Duration.hours(1),
  ROWS_PER_BATCH: 5_000,
} as const;

export const ANY_LAUNCH = 0;

const RunnerLineSchema = Schema.Struct({ seq: Schema.Number, text: Schema.String });

export type RunnerLine = typeof RunnerLineSchema.Type;

const RunnerLineFileSchema = Schema.Union([
  Schema.Struct({
    path: Schema.String,
    mode: Schema.Number,
    blobKey: Schema.String,
    byteCount: Schema.Number,
  }),
  Schema.Struct({
    path: Schema.String,
    contents: Schema.String,
    mode: Schema.Number,
  }),
]);

const insertLine = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    launch: Schema.Number,
    text: Schema.String,
    lineId: Schema.NullOr(Schema.String),
    files: Schema.NullOr(Schema.Array(RunnerLineFileSchema)),
    handed: Schema.NullOr(WireValueSchema),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ seq: Schema.Number }),
  execute: ({ userId, agentId, launch, text, lineId, files, handed, now }) =>
    Database.use((db) =>
      db
        .insert(runnerLine)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              agentId: sql<string>`${agentTable.id}`.as("agent_id"),
              userId: sql<string>`${agentTable.userId}`.as("user_id"),
              launch: sql<number>`${launch}::bigint`.as("launch"),
              text: sql<string>`${text}::text`.as("text"),
              lineId: sql<string | null>`${lineId}::uuid`.as("line_id"),
              createdAt: sql<Date>`${now}::timestamptz`.as("created_at"),
              acceptedAt: sql<Date | null>`null::timestamptz`.as("accepted_at"),
              files: sql<
                readonly RunnerLineFile[] | null
              >`${files === null ? null : JSON.stringify(files)}::jsonb`.as("files"),
              handed:
                sql<WireValue | null>`${handed === null ? null : JSON.stringify(handed)}::jsonb`.as(
                  "handed",
                ),
            })
            .from(agentTable)
            .where(and(eq(agentTable.id, agentId), eq(agentTable.userId, userId))),
        )
        .onConflictDoUpdate({
          target: [runnerLine.agentId, runnerLine.lineId],
          targetWhere: isNotNull(runnerLine.lineId),
          set: {
            launch: sql`case when ${runnerLine.launch} = ${ANY_LAUNCH} then excluded.launch else ${runnerLine.launch} end`,
          },
        })
        .returning({ seq: runnerLine.seq }),
    ),
});

const deleteExpired = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, before: Schema.Date }),
  execute: ({ userId, agentId, before }) =>
    Database.use((db) =>
      db
        .delete(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            lt(runnerLine.createdAt, before),
          ),
        ),
    ),
});

function awaitsOpenTurn() {
  return awaitsTurnIn(inArray(turns.status, [...TURN_UNFINISHED]));
}

function messageOfLine() {
  return sql`${messages.clientId} = ${runnerLine.lineId}::text`;
}

function turnOfMessage() {
  return eq(turns.id, sql`coalesce(${messages.turnId}, ${messages.awaitsTurnId})`);
}

function awaitsTurnIn(standing: SQL | undefined) {
  return exists(
    queryBuilder
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(agentTable, eq(agentTable.conversationId, messages.conversationId))
      .innerJoin(turns, turnOfMessage())
      .where(and(eq(agentTable.id, runnerLine.agentId), messageOfLine(), standing)),
  );
}

const deletePrunable = SqlSchema.findAll({
  Request: Schema.Struct({
    createdBefore: Schema.Date,
    doneBefore: Schema.Date,
    rows: Schema.Int,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ createdBefore, doneBefore, rows }) =>
    Database.use((db) => {
      const prunable = db
        .select({ id: runnerLine.id })
        .from(runnerLine)
        .where(
          or(
            and(lt(runnerLine.createdAt, createdBefore), not(awaitsOpenTurn())),
            and(
              isNotNull(runnerLine.acceptedAt),
              awaitsTurnIn(
                and(
                  inArray(turns.status, [TURN_STATUS.SETTLED, TURN_STATUS.CANCELED]),
                  lt(turns.settledAt, doneBefore),
                ),
              ),
            ),
          ),
        )
        .limit(rows)
        .for("update", { skipLocked: true });

      return db
        .delete(runnerLine)
        .where(sql`${runnerLine.id} = any(array(${prunable}))`)
        .returning({ id: runnerLine.id });
    }),
});

function standingRecordOf(launch: number, standing: SQL) {
  return exists(
    queryBuilder
      .select({ id: agentRunnerRecord.agentId })
      .from(agentRunnerRecord)
      .innerJoin(agentTable, eq(agentTable.id, agentRunnerRecord.agentId))
      .innerJoin(
        conversations,
        and(
          eq(conversations.id, agentTable.conversationId),
          eq(conversations.runtimeSessionId, agentRunnerRecord.sessionId),
        ),
      )
      .where(
        and(
          eq(agentRunnerRecord.userId, runnerLine.userId),
          eq(agentRunnerRecord.agentId, runnerLine.agentId),
          eq(agentRunnerRecord.firstSequence, launch),
          standing,
        ),
      ),
  );
}

function launchOnAgentMode(launch: number) {
  const full = AGENT_PERMISSION_MODE.FULL_ACCESS;

  return standingRecordOf(
    launch,
    sql`coalesce(${agentRunnerRecord.permissionMode}, ${full}) = coalesce(${agentTable.permissionMode}, ${full})`,
  );
}

function runnerNotYetRunning(launch: number) {
  return standingRecordOf(launch, isNull(agentRunnerRecord.sandboxSessionId));
}

function reachesInStandingMode(launch: number) {
  return or(awaitsTurnIn(startedTurn()), launchOnAgentMode(launch));
}

function bearerStands(runnerTokenHash: string) {
  return exists(
    queryBuilder
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(
        and(eq(agentTable.id, runnerLine.agentId), eq(agentTable.runnerTokenHash, runnerTokenHash)),
      ),
  );
}

const findLinesPast = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    launch: Schema.Number,
    after: Schema.Number,
    limit: Schema.Number,
    runnerTokenHash: Schema.optionalKey(Schema.String),
  }),
  Result: RunnerLineSchema,
  execute: ({ userId, agentId, launch, after, limit, runnerTokenHash }) =>
    Database.use((db) =>
      db
        .select({ seq: runnerLine.seq, text: runnerLine.text })
        .from(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            runnerTokenHash === undefined ? undefined : bearerStands(runnerTokenHash),
            not(runnerNotYetRunning(launch)),
            gt(runnerLine.seq, after),
            or(isNull(runnerLine.lineId), isNull(runnerLine.acceptedAt)),
            or(isNull(runnerLine.lineId), reachesInStandingMode(launch)),
            or(
              eq(runnerLine.launch, launch),
              and(lt(runnerLine.launch, launch), isNotNull(runnerLine.lineId), awaitsOpenTurn()),
            ),
          ),
        )
        .orderBy(asc(runnerLine.seq))
        .limit(limit),
    ),
});

const waitingSince = sql<Date>`greatest(${runnerLine.createdAt}, ${turns.queuedAt})`.mapWith(
  runnerLine.createdAt,
);

const findWaiting = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ since: Schema.Date }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ since: waitingSince })
        .from(runnerLine)
        .innerJoin(agentTable, eq(agentTable.id, runnerLine.agentId))
        .innerJoin(
          messages,
          and(eq(messages.conversationId, agentTable.conversationId), messageOfLine()),
        )
        .innerJoin(turns, turnOfMessage())
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            isNotNull(runnerLine.lineId),
            isNull(runnerLine.acceptedAt),
            inArray(turns.status, [...TURN_UNFINISHED]),
          ),
        )
        .orderBy(asc(waitingSince))
        .limit(1),
    ),
});

const findLaunchOffered = (db: ScopedDatabase) =>
  SqlSchema.findOneOption({
    Request: Schema.Struct({ agentId: Schema.String, launch: Schema.Number }),
    Result: Schema.Struct({ at: Schema.Date }),
    execute: ({ agentId, launch }) =>
      Database.use((raw) =>
        raw
          .select({ at: runnerLine.createdAt })
          .from(runnerLine)
          .where(
            and(
              inArray(
                runnerLine.agentId,
                db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
              ),
              eq(runnerLine.launch, launch),
              isNull(runnerLine.lineId),
            ),
          )
          .orderBy(asc(runnerLine.seq))
          .limit(1),
      ),
  });

const findFirstWaiting = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ lineId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ lineId: sql<string>`${runnerLine.lineId}` })
        .from(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            isNotNull(runnerLine.lineId),
            isNull(runnerLine.acceptedAt),
            awaitsOpenTurn(),
          ),
        )
        .orderBy(asc(runnerLine.seq))
        .limit(1),
    ),
});

const writeNoted = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    lineId: Schema.String,
    note: Schema.String,
  }),
  execute: ({ userId, agentId, lineId, note }) =>
    Database.use((db) =>
      db
        .update(runnerLine)
        .set({
          text: sql`jsonb_set(${runnerLine.text}::jsonb, '{content}', jsonb_build_array(jsonb_build_object('type', 'text', 'text', ${note}::text)) || (${runnerLine.text}::jsonb -> 'content'))::text`,
        })
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            eq(runnerLine.lineId, lineId),
            isNull(runnerLine.acceptedAt),
            sql`not ((${runnerLine.text}::jsonb -> 'content') @> jsonb_build_array(jsonb_build_object('type', 'text', 'text', ${note}::text)))`,
          ),
        ),
    ),
});

const deleteHandedOn = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .delete(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            or(
              isNull(runnerLine.lineId),
              and(isNull(runnerLine.acceptedAt), not(awaitsOpenTurn())),
            ),
          ),
        ),
    ),
});

const deleteLine = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, lineId: Schema.String }),
  execute: ({ userId, agentId, lineId }) =>
    Database.use((db) =>
      db
        .delete(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            eq(runnerLine.lineId, lineId),
            isNull(runnerLine.acceptedAt),
          ),
        ),
    ),
});

const deleteLineOutright = (db: ScopedDatabase) =>
  SqlSchema.void({
    Request: Schema.Struct({ agentId: Schema.String, lineId: Schema.String }),
    execute: ({ agentId, lineId }) =>
      Database.use((raw) =>
        raw
          .delete(runnerLine)
          .where(
            and(
              inArray(
                runnerLine.agentId,
                db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
              ),
              eq(runnerLine.lineId, lineId),
            ),
          ),
      ),
  });

const writeAccepted = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    lineId: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ handed: Schema.NullOr(WireValueSchema) }),
  execute: ({ userId, agentId, lineId, now }) =>
    Database.use((db) =>
      db
        .update(runnerLine)
        .set({ acceptedAt: now })
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            eq(runnerLine.lineId, lineId),
            isNull(runnerLine.acceptedAt),
          ),
        )
        .returning({ handed: runnerLine.handed }),
    ),
});

const writeRequeued = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, lineId: Schema.String }),
  execute: ({ userId, agentId, lineId }) =>
    Database.use((db) =>
      db
        .update(runnerLine)
        .set({
          acceptedAt: null,
          launch: ANY_LAUNCH,
          text: sql`(${runnerLine.text}::jsonb || '{"resent":true}'::jsonb)::text`,
        })
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            eq(runnerLine.lineId, lineId),
          ),
        ),
    ),
});

const writeWaitingWordsSwapped = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    written: Schema.String,
    missed: Schema.String,
  }),
  execute: ({ userId, agentId, written, missed }) =>
    Database.use((db) =>
      db
        .update(runnerLine)
        .set({ text: sql`replace(${runnerLine.text}, ${written}, ${missed})` })
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            isNotNull(runnerLine.lineId),
            isNull(runnerLine.acceptedAt),
            isNotNull(runnerLine.files),
          ),
        ),
    ),
});

const findWaitingFiles = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ files: Schema.Array(RunnerLineFileSchema) }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ files: sql<readonly RunnerLineFile[]>`${runnerLine.files}` })
        .from(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            isNotNull(runnerLine.lineId),
            isNull(runnerLine.acceptedAt),
            isNotNull(runnerLine.files),
            awaitsOpenTurn(),
          ),
        )
        .orderBy(asc(runnerLine.seq)),
    ),
});

const findPendingHanded = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ handed: WireValueSchema }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ handed: sql<WireValue>`${runnerLine.handed}` })
        .from(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            isNotNull(runnerLine.lineId),
            isNull(runnerLine.acceptedAt),
            isNotNull(runnerLine.handed),
            awaitsOpenTurn(),
          ),
        )
        .orderBy(desc(runnerLine.seq))
        .limit(1),
    ),
});

export function holdingAgentLines<A, E, R>(
  agentId: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError, R | SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(client`select pg_advisory_xact_lock(hashtextextended(${agentId}, 0))`, effect),
    ),
  );
}

export const RUNNER_RETIRE_HOLD = {
  TURN_AT_WORK: "turn at work",
  LINE_WAITING: "line waiting",
  AGENT_HELD: "agent row held",
} as const;

type RunnerRetireHold = (typeof RUNNER_RETIRE_HOLD)[keyof typeof RUNNER_RETIRE_HOLD];

export type RunnerRetirement =
  | { readonly retired: true; readonly bearer: string | null }
  | { readonly retired: false; readonly heldBy: RunnerRetireHold };

function agentLineWaiting(userId: string, agentId: string): SQL {
  return exists(
    queryBuilder
      .select({ seq: runnerLine.seq })
      .from(runnerLine)
      .where(
        and(
          eq(runnerLine.userId, userId),
          eq(runnerLine.agentId, agentId),
          isNotNull(runnerLine.lineId),
          isNull(runnerLine.acceptedAt),
          awaitsTurnIn(inArray(turns.status, [...TURN_OPEN])),
        ),
      ),
  );
}

const lockRetiringConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .innerJoin(agentTable, eq(agentTable.conversationId, conversations.id))
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId)))
        .for("update", { of: conversations }),
    ),
});

const lockRetiringAgent = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId)))
        .for("update", { noWait: true }),
    ),
});

const findRetireHolds = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({
    turnAtWork: Schema.Boolean,
    lineWaiting: Schema.Boolean,
  }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          turnAtWork: sql<boolean>`${agentAtWork()}`,
          lineWaiting: sql<boolean>`${agentLineWaiting(userId, agentId)}`,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentReachableBy(userId))),
    ),
});

const agentBefore = alias(agentTable, "agent_before");

const clearIdleRunnerToken = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ bearer: Schema.NullOr(Schema.String) }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ runnerTokenHash: null })
        .from(agentBefore)
        .where(
          and(
            eq(agentBefore.id, agentTable.id),
            eq(agentTable.id, agentId),
            agentReachableBy(userId),
            not(agentAtWork()),
            not(agentLineWaiting(userId, agentId)),
          ),
        )
        .returning({ bearer: agentBefore.runnerTokenHash }),
    ),
});

function lockHeldElsewhere(failure: StoreFailure): boolean {
  const wrapped = isSqlError(failure) || !("cause" in failure) ? failure : failure.cause;
  const sqlFailure = Cause.isCause(wrapped) ? Cause.squash(wrapped) : wrapped;

  return isSqlError(sqlFailure) && Predicate.isTagged(sqlFailure.reason, "LockTimeoutError");
}

function agentLockedWithoutWait(userId: string, agentId: string) {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(lockRetiringAgent({ userId, agentId })).pipe(
      Effect.as(true),
      Effect.catchIf(lockHeldElsewhere, () => Effect.succeed(false)),
    ),
  );
}

export const IDLE_RUNNER_TOKEN = { CLEARED: "cleared", KEPT: "kept" } as const;

type IdleRunnerToken = (typeof IDLE_RUNNER_TOKEN)[keyof typeof IDLE_RUNNER_TOKEN];

export function retireIdleRunner(
  userId: string,
  agentId: string,
  token: IdleRunnerToken = IDLE_RUNNER_TOKEN.CLEARED,
): RunnerLineEffect<RunnerRetirement> {
  if (!isUuid(agentId)) return Effect.succeed({ retired: true, bearer: null });

  return holdingAgentLines(
    agentId,
    Effect.gen(function* () {
      const reached = yield* lockRetiringConversation({ userId, agentId });

      if (Option.isNone(reached)) return { retired: true, bearer: null } as const;

      if (!(yield* agentLockedWithoutWait(userId, agentId))) {
        return { retired: false, heldBy: RUNNER_RETIRE_HOLD.AGENT_HELD } as const;
      }

      if (token === IDLE_RUNNER_TOKEN.CLEARED) {
        const cleared = yield* clearIdleRunnerToken({ userId, agentId });

        if (Option.isSome(cleared)) return { retired: true, bearer: cleared.value.bearer } as const;
      }

      const holds = yield* findRetireHolds({ userId, agentId });

      if (Option.isNone(holds)) return { retired: true, bearer: null } as const;

      if (token === IDLE_RUNNER_TOKEN.KEPT && !holds.value.lineWaiting && !holds.value.turnAtWork) {
        return { retired: true, bearer: null } as const;
      }

      if (holds.value.lineWaiting && !holds.value.turnAtWork) {
        return { retired: false, heldBy: RUNNER_RETIRE_HOLD.LINE_WAITING } as const;
      }

      return { retired: false, heldBy: RUNNER_RETIRE_HOLD.TURN_AT_WORK } as const;
    }),
  );
}

export function queueRunnerLine(
  userId: string,
  line: {
    readonly agentId: string;
    readonly launch: number;
    readonly text: string;
    readonly lineId?: string;
    readonly files?: readonly RunnerLineFile[];
    readonly handed?: WireValue;
  },
): RunnerLineEffect<Option.Option<number>> {
  return holdingAgentLines(
    line.agentId,
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;
      const before = new Date(now.getTime() - Duration.toMillis(RUNNER_LINE_EXPIRY));
      yield* deleteExpired({ userId, agentId: line.agentId, before });

      const rows = yield* insertLine({
        userId,
        agentId: line.agentId,
        launch: line.launch,
        text: line.text,
        lineId: line.lineId ?? null,
        files: line.files === undefined || line.files.length === 0 ? null : line.files,
        handed: line.handed ?? null,
        now,
      });

      return Option.map(Option.fromNullishOr(rows[0]), (row) => row.seq);
    }),
  );
}

export function pruneRunnerLines(now: Date): RunnerLineEffect<number> {
  return Effect.map(
    deletingAttachments(
      deletePrunable({
        createdBefore: new Date(now.getTime() - Duration.toMillis(RUNNER_LINE_EXPIRY)),
        doneBefore: new Date(now.getTime() - Duration.toMillis(RUNNER_LINE_PRUNE.DONE_FOR)),
        rows: RUNNER_LINE_PRUNE.ROWS_PER_BATCH,
      }),
    ),
    (deleted) => deleted.length,
  );
}

export function runnerLinesPast(
  userId: string,
  agentId: string,
  read: {
    readonly launch: number;
    readonly after: number;
    readonly limit: number;
    readonly runnerTokenHash?: string;
  },
): RunnerLineEffect<readonly RunnerLine[]> {
  return findLinesPast({ userId, agentId, ...read });
}

export function runnerLineWaitingSince(
  userId: string,
  agentId: string,
): RunnerLineEffect<Option.Option<Date>> {
  return Effect.map(
    findWaiting({ userId, agentId }),
    Option.map((row) => row.since),
  );
}

export function runnerLaunchOfferedAt(
  db: ScopedDatabase,
  id: string,
  launch: number,
): RunnerLineEffect<Option.Option<Date>> {
  return Effect.map(
    findLaunchOffered(db)({ agentId: id, launch }),
    Option.map((row) => row.at),
  );
}

export function firstWaitingRunnerLine(
  userId: string,
  agentId: string,
): RunnerLineEffect<Option.Option<string>> {
  return Effect.map(
    findFirstWaiting({ userId, agentId }),
    Option.map((row) => row.lineId),
  );
}

export function notedRunnerLine(
  userId: string,
  agentId: string,
  read: { readonly lineId: string; readonly note: string },
): RunnerLineEffect<void> {
  return holdingAgentLines(agentId, writeNoted({ userId, agentId, ...read }));
}

export function clearRunnerLines(userId: string, agentId: string): RunnerLineEffect<void> {
  return deleteHandedOn({ userId, agentId });
}

export function withdrawRunnerLine(
  userId: string,
  agentId: string,
  lineId: string,
): RunnerLineEffect<void> {
  return deleteLine({ userId, agentId, lineId });
}

export function discardRunnerLine(
  db: ScopedDatabase,
  id: string,
  lineId: string,
): RunnerLineEffect<void> {
  if (!isUuid(lineId)) return Effect.void;

  return deleteLineOutright(db)({ agentId: id, lineId });
}

export function acceptRunnerLine(
  userId: string,
  agentId: string,
  lineId: string,
): RunnerLineEffect<Option.Option<WireValue>> {
  if (!isUuid(lineId)) return Effect.succeed(Option.none());

  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeAccepted({ userId, agentId, lineId, now }), (rows) =>
      Option.fromNullishOr(rows[0]?.handed),
    ),
  );
}

export function requeueRunnerLine(
  userId: string,
  agentId: string,
  lineId: string,
): RunnerLineEffect<void> {
  if (!isUuid(lineId)) return Effect.void;

  return writeRequeued({ userId, agentId, lineId });
}

export function waitingRunnerFiles(
  userId: string,
  agentId: string,
): RunnerLineEffect<readonly RunnerLineFile[]> {
  return Effect.map(findWaitingFiles({ userId, agentId }), (rows) =>
    rows.flatMap((row) => row.files),
  );
}

export function swapWaitingRunnerWords(
  userId: string,
  agentId: string,
  swap: { readonly written: string; readonly missed: string },
): RunnerLineEffect<void> {
  return writeWaitingWordsSwapped({ userId, agentId, ...swap });
}

export function pendingRunnerHanded(
  userId: string,
  agentId: string,
): RunnerLineEffect<Option.Option<WireValue>> {
  return Effect.map(
    findPendingHanded({ userId, agentId }),
    Option.map((row) => row.handed),
  );
}
