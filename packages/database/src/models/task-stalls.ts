import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE, TURN_OPEN } from "@repo/wire";
import { and, eq, exists, gt, inArray, isNotNull, isNull, lte, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskStall } from "../schemas/task-stall.js";
import { workspaceExperiment } from "../schemas/workspace-experiment.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";

type TaskStallEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface QuietTask {
  readonly taskId: string;
  readonly taskName: string;
  readonly ownerAgentId: string;
  readonly ownerUserId: string;
  readonly ownerIsManager: boolean;
  readonly nudgedBefore: Date | null;
}

export interface UnansweredStall {
  readonly taskId: string;
  readonly taskName: string;
  readonly nudgedAgentId: string | null;
  readonly nudgedAt: Date;
  readonly chiefOfStaffId: string;
  readonly chiefOfStaffUserId: string;
}

const taskAgent = alias(agentTable, "task_agent");
const owner = alias(agentTable, "stall_owner");
const manager = alias(agentTable, "stall_manager");
const chief = alias(agentTable, "stall_chief");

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
});

const findQuiet = SqlSchema.findAll({
  Request: Schema.Struct({ quietBefore: Schema.Date, limit: Schema.Number }),
  Result: QuietRowSchema,
  execute: ({ quietBefore, limit }) =>
    Database.use((db) => {
      const quiet = db
        .select({
          taskId: sql<string>`${task.id}`.as("quiet_task_id"),
          taskName: sql<string>`${task.name}`.as("quiet_task_name"),
          ownerId: TASK_OWNER.as("quiet_owner_id"),
          lastEnded: LAST_TURN_ENDED.as("quiet_last_ended"),
          switchedOnAt: sql<Date>`${workspaceExperiment.changedAt}`.as("quiet_switched_on_at"),
          nudgedBefore: sql<Date | null>`${taskStall.nudgedAt}`.as("quiet_nudged_before"),
        })
        .from(task)
        .innerJoin(workspaceExperiment, NUDGE_SWITCHED_ON)
        .leftJoin(taskStall, eq(taskStall.taskId, task.id))
        .where(and(NOTHING_WAITED_ON, or(isNull(taskStall.taskId), not(NO_LINE_SINCE_NUDGE))))
        .as("quiet");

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
        })
        .from(quiet)
        .innerJoin(owner, eq(owner.id, quiet.ownerId))
        .where(
          and(
            sql`${quiet.lastEnded} < ${quietBefore.toISOString()}::timestamptz`,
            gt(quiet.lastEnded, quiet.switchedOnAt),
          ),
        )
        .orderBy(quiet.lastEnded)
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
});

const findUnanswered = SqlSchema.findAll({
  Request: Schema.Struct({
    nudgedBefore: Schema.Date,
    quietBefore: Schema.Date,
    limit: Schema.Number,
  }),
  Result: UnansweredRowSchema,
  execute: ({ nudgedBefore, quietBefore, limit }) =>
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
        })
        .from(task)
        .innerJoin(workspaceExperiment, NUDGE_SWITCHED_ON)
        .innerJoin(taskStall, eq(taskStall.taskId, task.id))
        .where(
          and(
            NOTHING_WAITED_ON,
            NO_LINE_SINCE_NUDGE,
            lte(taskStall.nudgedAt, nudgedBefore),
            gt(taskStall.nudgedAt, workspaceExperiment.changedAt),
            sql`${LAST_TURN_ENDED} < ${quietBefore.toISOString()}::timestamptz`,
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
        .orderBy(unanswered.nudgedAt)
        .limit(limit);
    }),
});

const ClaimedSchema = Schema.Struct({ taskId: Schema.String });

const claimNudge = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.String,
    agentId: Schema.String,
    at: Schema.Date,
    nudgedBefore: Schema.NullOr(Schema.Date),
  }),
  Result: ClaimedSchema,
  execute: ({ taskId, agentId, at, nudgedBefore }) =>
    Database.use((db) =>
      db
        .insert(taskStall)
        .values({ taskId, nudgedAt: at, nudgedAgentId: agentId, escalatedAt: null })
        .onConflictDoUpdate({
          target: taskStall.taskId,
          set: { nudgedAt: at, nudgedAgentId: agentId, escalatedAt: null },
          setWhere: nudgedBefore === null ? sql`false` : eq(taskStall.nudgedAt, nudgedBefore),
        })
        .returning({ taskId: taskStall.taskId }),
    ),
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

export function quietTasks(
  quietBefore: Date,
  limit: number,
): TaskStallEffect<readonly QuietTask[]> {
  return Effect.map(findQuiet({ quietBefore, limit }), (rows) =>
    rows.map(({ ownerKind, ...row }) => ({
      ...row,
      ownerIsManager: ownerKind === AGENT_KIND.MANAGER,
    })),
  );
}

export function unansweredStalls(
  nudgedBefore: Date,
  quietBefore: Date,
  limit: number,
): TaskStallEffect<readonly UnansweredStall[]> {
  return findUnanswered({ nudgedBefore, quietBefore, limit });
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
