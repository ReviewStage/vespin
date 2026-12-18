import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE, TURN_OPEN } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import {
  and,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Clock, Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskStall } from "../schemas/task-stall.js";
import { workspaceExperiment } from "../schemas/workspace-experiment.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";

type TaskStallEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const QUIET_TASK_WINDOW = {
  QUIET_FOR: Duration.minutes(30),
  UNANSWERED_FOR: Duration.hours(4),
  BACKOFF: 4,
  QUIET_AT_MOST: Duration.hours(24),
} as const;

const QUIET_FOR_MS = Duration.toMillis(QUIET_TASK_WINDOW.QUIET_FOR);

const QUIET_AT_MOST_MS = Duration.toMillis(QUIET_TASK_WINDOW.QUIET_AT_MOST);

export function quietTaskWindow(nudges: number): number {
  return Math.min(QUIET_FOR_MS * QUIET_TASK_WINDOW.BACKOFF ** nudges, QUIET_AT_MOST_MS);
}

export function quietTaskNudgeKey(taskId: string, at: Date): string {
  return `quiet-task-nudge:${taskId}:${at.getTime()}`;
}

export const QUIET_TASK_SUBJECT = {
  TASK: "task",
  AGENT: "agent",
  CONVERSATION: "conversation",
} as const;

type QuietTaskSubject = (typeof QUIET_TASK_SUBJECT)[keyof typeof QUIET_TASK_SUBJECT];

export interface QuietTask {
  readonly taskId: string;
  readonly taskName: string;
  readonly ownerAgentId: string;
  readonly ownerUserId: string;
  readonly ownerIsManager: boolean;
  readonly nudgedBefore: Date | null;
  readonly nudges: number;
  readonly quietSince: Date;
}

export interface UnansweredStall {
  readonly taskId: string;
  readonly taskName: string;
  readonly nudgedAgentId: string | null;
  readonly nudgedAt: Date;
  readonly chiefOfStaffId: string;
  readonly chiefOfStaffUserId: string;
  readonly quietSince: Date;
}

const taskAgent = alias(agentTable, "task_agent");
const owner = alias(agentTable, "stall_owner");
const manager = alias(agentTable, "stall_manager");
const chief = alias(agentTable, "stall_chief");
const managerAsk = alias(inboxItem, "manager_ask");
const managerAskLine = alias(inboxMessage, "manager_ask_line");
const managerAskTurnLine = alias(messages, "manager_ask_turn_line");
const managerAskTurnSender = alias(agentTable, "manager_ask_turn_sender");
const nudgedOwner = alias(agentTable, "nudged_owner");
const nudgeLine = alias(messages, "nudge_line");
const nudgeReply = alias(inboxMessage, "nudge_reply");
const nudgeTurn = alias(turns, "nudge_turn");

const OF_TASK_AGENTS = sql`${turns.conversationId} in (select ${taskAgent.conversationId} from ${agentTable} ${sql.identifier("task_agent")} where ${taskAgent.taskId} = ${task.id})`;

const LAST_TURN_ENDED = sql<Date | null>`(select max(${turns.settledAt}) from ${turns} where ${OF_TASK_AGENTS})`;

const TURN_RUNNING = queryBuilder
  .select({ id: turns.id })
  .from(turns)
  .where(and(OF_TASK_AGENTS, inArray(turns.status, [...TURN_OPEN])));

const LATEST_OUTSIDE_LINE = sql<Date | null>`(select max(${messages.placedAt}) from ${messages} where ${messages.conversationId} in (select ${taskAgent.conversationId} from ${agentTable} ${sql.identifier("task_agent")} where ${taskAgent.taskId} = ${task.id}) and ${messages.role} = ${MESSAGE_ROLE.USER} and ${messages.sender} is distinct from ${MESSAGE_SENDER.APP})`;

const OPEN_ASK = queryBuilder
  .select({ id: inboxItem.id })
  .from(inboxItem)
  .where(
    and(
      eq(inboxItem.taskId, task.id),
      eq(inboxItem.status, INBOX_STATUS.OPEN),
      or(isNotNull(inboxItem.openAskMessageId), eq(inboxItem.needsReply, true)),
    ),
  );

const managerAskOnTask = (ofAsk: SQL | undefined) =>
  queryBuilder
    .select({ id: managerAsk.id })
    .from(managerAsk)
    .innerJoin(managerAskLine, eq(managerAskLine.id, managerAsk.openAskMessageId))
    .innerJoin(managerAskTurnLine, eq(managerAskTurnLine.turnId, managerAskLine.turnId))
    .leftJoin(managerAskTurnSender, eq(managerAskTurnSender.id, managerAskTurnLine.senderAgentId))
    .where(
      and(
        ofAsk,
        eq(managerAsk.organizationId, task.organizationId),
        isNull(managerAsk.taskId),
        eq(managerAsk.status, INBOX_STATUS.OPEN),
        lte(managerAskTurnLine.placedAt, managerAskLine.createdAt),
        or(
          eq(managerAskTurnSender.taskId, task.id),
          eq(managerAskTurnLine.clientId, taskStall.nudgeLineId),
        ),
      ),
    );

const MANAGER_ASK_ON_TASK = managerAskOnTask(undefined);

const managerAnsweredNudge = (settled: boolean) =>
  queryBuilder
    .select({ id: nudgeReply.id })
    .from(nudgedOwner)
    .innerJoin(
      nudgeLine,
      and(
        eq(nudgeLine.conversationId, nudgedOwner.conversationId),
        eq(nudgeLine.clientId, taskStall.nudgeLineId),
      ),
    )
    .innerJoin(
      nudgeReply,
      and(
        eq(nudgeReply.turnId, nudgeLine.turnId),
        eq(nudgeReply.agentId, nudgedOwner.id),
        eq(nudgeReply.author, INBOX_MESSAGE_AUTHOR.AGENT),
        gt(nudgeReply.createdAt, nudgeLine.placedAt),
      ),
    )
    .innerJoin(nudgeTurn, eq(nudgeTurn.id, nudgeLine.turnId))
    .where(
      and(
        eq(nudgedOwner.id, taskStall.nudgedAgentId),
        eq(nudgedOwner.kind, AGENT_KIND.MANAGER),
        eq(nudgedOwner.organizationId, task.organizationId),
        settled ? not(inArray(nudgeTurn.status, [...TURN_OPEN])) : undefined,
      ),
    );

const MANAGER_ANSWERED_NUDGE = managerAnsweredNudge(false);

const MANAGER_ANSWERED_NUDGE_SETTLED = managerAnsweredNudge(true);

const BOOKED_WAKEUP = queryBuilder
  .select({ id: agentWakeupTable.id })
  .from(agentWakeupTable)
  .innerJoin(taskAgent, eq(taskAgent.id, agentWakeupTable.agentId))
  .where(eq(taskAgent.taskId, task.id));

const NUDGE_SWITCHED_ON = and(
  eq(workspaceExperiment.organizationId, task.organizationId),
  eq(workspaceExperiment.experiment, EXPERIMENT.QUIET_TASK_NUDGES),
  eq(workspaceExperiment.on, true),
);

const NOTHING_WAITED_ON = and(
  eq(task.status, TASK_STATUS.IN_PROGRESS),
  not(exists(TURN_RUNNING)),
  not(exists(OPEN_ASK)),
  not(exists(MANAGER_ASK_ON_TASK)),
  not(exists(BOOKED_WAKEUP)),
);

const NO_LINE_SINCE_NUDGE = sql`coalesce(${LATEST_OUTSIDE_LINE} <= ${taskStall.nudgedAt}, true)`;

const TASK_OWNER = sql<
  string | null
>`coalesce((select ${manager.id} from ${agentTable} ${sql.identifier("stall_manager")} where ${manager.id} = ${task.managerAgentId} and ${manager.archivedAt} is null), (select ${taskAgent.id} from ${agentTable} ${sql.identifier("task_agent")} inner join ${conversations} on ${conversations.id} = ${taskAgent.conversationId} where ${taskAgent.taskId} = ${task.id} and ${taskAgent.archivedAt} is null and ${taskAgent.kind} = ${AGENT_KIND.CODER} order by ${conversations.lastActivityAt} desc limit 1))`;

const QuietRowSchema = Schema.Struct({
  taskId: Schema.String,
  taskName: Schema.String,
  ownerAgentId: Schema.String,
  ownerUserId: Schema.String,
  ownerKind: Schema.String,
  nudgedBefore: Schema.NullOr(InstantColumnSchema),
  nudges: Schema.Number,
  quietSince: InstantColumnSchema,
});

const QUIET_WINDOW_OF = (nudges: SQL) =>
  sql`(least(${sql.raw(String(QUIET_FOR_MS))} * power(${sql.raw(String(QUIET_TASK_WINDOW.BACKOFF))}, ${nudges}), ${sql.raw(String(QUIET_AT_MOST_MS))}) * interval '1 millisecond')`;

const ofTask = (taskId: string | null): SQL | undefined =>
  taskId === null ? undefined : eq(task.id, taskId);

const before = (at: SQL, bound: Date | null): SQL | undefined =>
  bound === null ? undefined : sql`${at} < ${bound.toISOString()}::timestamptz`;

const findQuiet = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.NullOr(Schema.String),
    dueBy: Schema.NullOr(Schema.Date),
    limit: Schema.Number,
  }),
  Result: QuietRowSchema,
  execute: ({ taskId, dueBy, limit }) =>
    Database.use((db) => {
      const quiet = db
        .select({
          taskId: sql<string>`${task.id}`.as("quiet_task_id"),
          taskName: sql<string>`${task.name}`.as("quiet_task_name"),
          ownerId: TASK_OWNER.as("quiet_owner_id"),
          lastEnded: LAST_TURN_ENDED.as("quiet_last_ended"),
          switchedOnAt: sql<Date>`${workspaceExperiment.changedAt}`.as("quiet_switched_on_at"),
          nudgedBefore: sql<Date | null>`${taskStall.nudgedAt}`.as("quiet_nudged_before"),
          nudges: sql<number>`coalesce(${taskStall.nudges}, 0)`.as("quiet_nudges"),
        })
        .from(task)
        .innerJoin(workspaceExperiment, NUDGE_SWITCHED_ON)
        .leftJoin(taskStall, eq(taskStall.taskId, task.id))
        .where(
          and(
            ofTask(taskId),
            NOTHING_WAITED_ON,
            or(
              isNull(taskStall.taskId),
              not(NO_LINE_SINCE_NUDGE),
              exists(MANAGER_ANSWERED_NUDGE_SETTLED),
            ),
          ),
        )
        .as("quiet");

      const since = sql`greatest(${quiet.lastEnded}, ${quiet.nudgedBefore})`;

      return db
        .select({
          taskId: quiet.taskId,
          taskName: quiet.taskName,
          ownerAgentId: owner.id,
          ownerUserId: owner.userId,
          ownerKind: owner.kind,
          nudgedBefore: sql<Date | null>`${quiet.nudgedBefore}`
            .mapWith(taskStall.nudgedAt)
            .as("nudged_before"),
          nudges: sql<number>`${quiet.nudges}`.mapWith(Number).as("nudges"),
          quietSince: sql<Date>`${since}`.mapWith(taskStall.nudgedAt).as("quiet_since"),
        })
        .from(quiet)
        .innerJoin(owner, eq(owner.id, quiet.ownerId))
        .where(
          and(
            before(sql`${since} + ${QUIET_WINDOW_OF(sql`${quiet.nudges}`)}`, dueBy),
            gt(quiet.lastEnded, quiet.switchedOnAt),
          ),
        )
        .orderBy(sql`${since} + ${QUIET_WINDOW_OF(sql`${quiet.nudges}`)}`)
        .limit(limit);
    }),
});

const UnansweredRowSchema = Schema.Struct({
  taskId: Schema.String,
  taskName: Schema.String,
  nudgedAgentId: Schema.NullOr(Schema.String),
  nudgedAt: InstantColumnSchema,
  chiefOfStaffId: Schema.String,
  chiefOfStaffUserId: Schema.String,
  quietSince: InstantColumnSchema,
});

const findUnanswered = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.NullOr(Schema.String),
    nudgedBefore: Schema.NullOr(Schema.Date),
    quietBefore: Schema.NullOr(Schema.Date),
    limit: Schema.Number,
  }),
  Result: UnansweredRowSchema,
  execute: ({ taskId, nudgedBefore, quietBefore, limit }) =>
    Database.use((db) => {
      const unanswered = db
        .select({
          taskId: sql<string>`${task.id}`.as("unanswered_task_id"),
          taskName: sql<string>`${task.name}`.as("unanswered_task_name"),
          organizationId: sql<string>`${task.organizationId}`.as("unanswered_organization_id"),
          servedUserId: sql<string | null>`coalesce(${task.assigneeId}, ${task.userId})`.as(
            "unanswered_served_user_id",
          ),
          nudgedAgentId: sql<string | null>`${taskStall.nudgedAgentId}`.as(
            "unanswered_nudged_agent_id",
          ),
          nudgedAt: sql<Date>`${taskStall.nudgedAt}`.as("unanswered_nudged_at"),
          lastEnded: LAST_TURN_ENDED.as("unanswered_last_ended"),
        })
        .from(task)
        .innerJoin(workspaceExperiment, NUDGE_SWITCHED_ON)
        .innerJoin(taskStall, eq(taskStall.taskId, task.id))
        .where(
          and(
            ofTask(taskId),
            NOTHING_WAITED_ON,
            NO_LINE_SINCE_NUDGE,
            not(exists(MANAGER_ANSWERED_NUDGE)),
            nudgedBefore === null ? undefined : lte(taskStall.nudgedAt, nudgedBefore),
            gt(taskStall.nudgedAt, workspaceExperiment.changedAt),
            isNull(taskStall.escalatedAt),
          ),
        )
        .as("unanswered");

      return db
        .select({
          taskId: unanswered.taskId,
          taskName: unanswered.taskName,
          nudgedAgentId: unanswered.nudgedAgentId,
          nudgedAt: sql<Date>`${unanswered.nudgedAt}`.mapWith(taskStall.nudgedAt).as("nudged_at"),
          chiefOfStaffId: chief.id,
          chiefOfStaffUserId: chief.userId,
          quietSince: sql<Date>`${unanswered.lastEnded}`
            .mapWith(taskStall.nudgedAt)
            .as("quiet_since"),
        })
        .from(unanswered)
        .innerJoin(
          chief,
          and(
            eq(chief.organizationId, unanswered.organizationId),
            eq(chief.servesUserId, unanswered.servedUserId),
            eq(chief.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
            isNull(chief.archivedAt),
          ),
        )
        .where(
          and(isNotNull(unanswered.lastEnded), before(sql`${unanswered.lastEnded}`, quietBefore)),
        )
        .orderBy(unanswered.nudgedAt)
        .limit(limit);
    }),
});

const taskOfAgentWhere = (where: SQL) =>
  inArray(task.id, queryBuilder.select({ taskId: taskAgent.taskId }).from(taskAgent).where(where));

const QUIET_CANDIDATE_OF: Record<QuietTaskSubject, (id: string) => SQL> = {
  [QUIET_TASK_SUBJECT.TASK]: (id) => eq(task.id, id),
  [QUIET_TASK_SUBJECT.AGENT]: (id) => taskOfAgentWhere(eq(taskAgent.id, id)),
  [QUIET_TASK_SUBJECT.CONVERSATION]: (id) => taskOfAgentWhere(eq(taskAgent.conversationId, id)),
};

const QuietCandidateSchema = Schema.Struct({
  taskId: Schema.String,
  lastEnded: Schema.NullOr(InstantColumnSchema),
});

const findQuietCandidates = SqlSchema.findAll({
  Request: Schema.Struct({
    subject: Schema.Literals(Object.values(QUIET_TASK_SUBJECT)),
    id: Schema.String,
  }),
  Result: QuietCandidateSchema,
  execute: ({ subject, id }) =>
    Database.use((db) =>
      db
        .select({
          taskId: task.id,
          lastEnded: sql<Date | null>`${LAST_TURN_ENDED}`.mapWith(taskStall.nudgedAt),
        })
        .from(task)
        .innerJoin(workspaceExperiment, NUDGE_SWITCHED_ON)
        .where(and(QUIET_CANDIDATE_OF[subject](id), eq(task.status, TASK_STATUS.IN_PROGRESS))),
    ),
});

const findHeldByManagerAsk = SqlSchema.findAll({
  Request: Schema.Struct({ itemId: Schema.String }),
  Result: Schema.Struct({ taskId: Schema.String }),
  execute: ({ itemId }) =>
    Database.use((db) =>
      db
        .select({ taskId: task.id })
        .from(task)
        .leftJoin(taskStall, eq(taskStall.taskId, task.id))
        .where(
          and(
            eq(task.status, TASK_STATUS.IN_PROGRESS),
            exists(managerAskOnTask(eq(managerAsk.id, itemId))),
          ),
        ),
    ),
});

export function tasksHeldByManagerAsk(itemId: string): TaskStallEffect<readonly string[]> {
  return Effect.map(findHeldByManagerAsk({ itemId }), (rows) => rows.map((row) => row.taskId));
}

const ClaimedSchema = Schema.Struct({ taskId: Schema.String });

const claimNudge = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.String,
    agentId: Schema.String,
    at: Schema.Date,
    nudgedBefore: Schema.NullOr(Schema.Date),
  }),
  Result: ClaimedSchema,
  execute: ({ taskId, agentId, at, nudgedBefore }) => {
    const nudged = {
      nudgedAt: at,
      nudgedAgentId: agentId,
      nudgeLineId: sentLineId(quietTaskNudgeKey(taskId, at)),
      escalatedAt: null,
    };

    return Database.use((db) =>
      db
        .insert(taskStall)
        .values({ taskId, ...nudged, nudges: 1 })
        .onConflictDoUpdate({
          target: taskStall.taskId,
          set: { ...nudged, nudges: sql`${taskStall.nudges} + 1` },
          setWhere: nudgedBefore === null ? sql`false` : eq(taskStall.nudgedAt, nudgedBefore),
        })
        .returning({ taskId: taskStall.taskId }),
    );
  },
});

const claimEscalation = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String, nudgedAt: Schema.Date, at: Schema.Date }),
  Result: ClaimedSchema,
  execute: ({ taskId, nudgedAt, at }) =>
    Database.use((db) =>
      db
        .update(taskStall)
        .set({ escalatedAt: at })
        .where(
          and(
            eq(taskStall.taskId, taskId),
            eq(taskStall.nudgedAt, nudgedAt),
            isNull(taskStall.escalatedAt),
          ),
        )
        .returning({ taskId: taskStall.taskId }),
    ),
});

function quietOf(rows: readonly (typeof QuietRowSchema.Type)[]): readonly QuietTask[] {
  return rows.map(({ ownerKind, ...row }) => ({
    ...row,
    ownerIsManager: ownerKind === AGENT_KIND.MANAGER,
  }));
}

export function quietTasks(dueBy: Date, limit: number): TaskStallEffect<readonly QuietTask[]> {
  return Effect.map(findQuiet({ taskId: null, dueBy, limit }), quietOf);
}

export function quietTaskOf(taskId: string): TaskStallEffect<Option.Option<QuietTask>> {
  return Effect.map(findQuiet({ taskId, dueBy: null, limit: 1 }), (rows) =>
    Option.fromNullishOr(quietOf(rows)[0]),
  );
}

export function unansweredStalls(
  nudgedBefore: Date,
  quietBefore: Date,
  limit: number,
): TaskStallEffect<readonly UnansweredStall[]> {
  return findUnanswered({ taskId: null, nudgedBefore, quietBefore, limit });
}

export function unansweredStallOf(taskId: string): TaskStallEffect<Option.Option<UnansweredStall>> {
  return Effect.map(
    findUnanswered({ taskId, nudgedBefore: null, quietBefore: null, limit: 1 }),
    (rows) => Option.fromNullishOr(rows[0]),
  );
}

export function quietTaskNudgeDue(quiet: Pick<QuietTask, "quietSince" | "nudges">): number {
  return quiet.quietSince.getTime() + quietTaskWindow(quiet.nudges);
}

export function quietTaskEscalationDue(
  stall: Pick<UnansweredStall, "nudgedAt" | "quietSince">,
): number {
  return Math.max(
    stall.nudgedAt.getTime() + Duration.toMillis(QUIET_TASK_WINDOW.UNANSWERED_FOR),
    stall.quietSince.getTime() + QUIET_FOR_MS,
  );
}

export function quietTaskChecksArmed(subject: QuietTaskSubject, id: string): TaskStallEffect<void> {
  return Effect.gen(function* () {
    const candidates = yield* findQuietCandidates({ subject, id });
    const now = yield* Clock.currentTimeMillis;

    yield* Effect.forEach(
      candidates,
      ({ taskId, lastEnded }) =>
        lastEnded === null
          ? Effect.void
          : armDueCheck({
              kind: DUE_CHECK_KIND.QUIET_TASK,
              id: taskId,
              dueAt: Math.max(now, lastEnded.getTime() + QUIET_FOR_MS),
            }),
      { discard: true },
    );
  });
}

export function claimedStallNudge(quiet: QuietTask, at: Date): TaskStallEffect<boolean> {
  return Effect.map(
    claimNudge({
      taskId: quiet.taskId,
      agentId: quiet.ownerAgentId,
      at,
      nudgedBefore: quiet.nudgedBefore,
    }),
    (rows) => rows.length > 0,
  );
}

export function claimedStallEscalation(stall: UnansweredStall, at: Date): TaskStallEffect<boolean> {
  return Effect.map(
    claimEscalation({ taskId: stall.taskId, nudgedAt: stall.nudgedAt, at }),
    (rows) => rows.length > 0,
  );
}

export function quietTaskChecksTried(
  subject: QuietTaskSubject,
  id: string,
): Effect.Effect<void, never, DatabaseServices> {
  return quietTaskChecksArmed(subject, id).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a quiet task's check was not armed: ${failure._tag}`),
    ),
    Effect.annotateLogs({ quietTaskSubject: subject, quietTaskSubjectId: id }),
  );
}
