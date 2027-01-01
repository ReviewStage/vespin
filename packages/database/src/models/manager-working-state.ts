import { automationTriggerSchema } from "@repo/features/automation-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_SETTLED, TASK_STATUS } from "@repo/features/task-wire";
import { and, asc, desc, eq, gte, isNotNull, notInArray, sql } from "drizzle-orm";
import { type Effect, type Option, Schema } from "effect";
import { AgentWakeupStateSchema } from "../agent-wakeup-state.js";
import { ScopedDatabaseSchema } from "../core/member-database.js";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { task } from "../schemas/task.js";

const ManagerReadSchema = Schema.Struct({
  db: ScopedDatabaseSchema,
  managerId: Schema.String,
  limit: Schema.Number,
});

export interface ManagerRead {
  readonly managerId: string;
  readonly limit: number;
}

const TOTAL = sql<number>`(count(*) over ())::int`;

const WORK_FIRST = sql`case ${task.status} when ${TASK_STATUS.IN_PROGRESS} then 0 when ${TASK_STATUS.TODO} then 1 else 2 end`;

const findOpenAsks = findRows({
  Request: ManagerReadSchema,
  execute: ({ db, managerId, limit }) =>
    db
      .selectInboxItems(
        {
          title: inboxItem.title,
          chatId: inboxMessage.chatId,
          waitsOnName: user.name,
          postedAt: inboxItem.postedAt,
          total: TOTAL,
        },
        and(eq(inboxItem.agentId, managerId), eq(inboxItem.status, INBOX_STATUS.OPEN)),
      )
      .innerJoin(inboxMessage, eq(inboxMessage.id, inboxItem.openAskMessageId))
      .leftJoin(user, eq(user.id, inboxItem.addresseeId))
      .orderBy(desc(inboxItem.postedAt), desc(inboxItem.id))
      .limit(limit),
});

const findActiveTasks = findRows({
  Request: ManagerReadSchema,
  execute: ({ db, managerId, limit }) =>
    db
      .selectTasks(
        {
          id: task.id,
          number: task.number,
          name: task.name,
          status: task.status,
          total: TOTAL,
        },
        and(eq(task.managerAgentId, managerId), notInArray(task.status, [...TASK_SETTLED])),
      )
      .orderBy(WORK_FIRST, desc(task.updatedAt), desc(task.id))
      .limit(limit),
});

const findActiveAutomations = findRows({
  Request: ManagerReadSchema,
  decode: { trigger: automationTriggerSchema },
  execute: ({ db, managerId, limit }) =>
    db
      .selectAutomations(
        {
          id: automation.id,
          name: automation.name,
          trigger: automation.trigger,
          nextRunAt: automation.nextRunAt,
          total: TOTAL,
        },
        and(eq(automation.targetAgentId, managerId), eq(automation.enabled, true)),
      )
      .orderBy(
        desc(isNotNull(automation.nextRunAt)),
        asc(automation.nextRunAt),
        desc(automation.createdAt),
        desc(automation.id),
      )
      .limit(limit),
});

const findBookedWakeup = findRowOption({
  Request: Schema.Struct({
    db: ScopedDatabaseSchema,
    managerId: Schema.String,
    dueSince: Schema.Date,
  }),
  decode: { at: Schema.Date, state: AgentWakeupStateSchema },
  execute: ({ db, managerId, dueSince }) =>
    db.selectAgents(
      { at: agentTable.wakeupDueAt, state: agentTable.wakeupState },
      and(eq(agentTable.id, managerId), gte(agentTable.wakeupDueAt, dueSince)),
    ),
});

export type ManagerWakeup = RowOf<typeof findBookedWakeup>;

export type ManagerOpenAsk = RowOf<typeof findOpenAsks>;

export type ManagerActiveTask = RowOf<typeof findActiveTasks>;

export type ManagerActiveAutomation = RowOf<typeof findActiveAutomations>;

type ManagerStateEffect<A> = Effect.Effect<readonly A[], StoreFailure, DatabaseServices>;

export function readManagerOpenAsks(
  db: ScopedDatabase,
  read: ManagerRead,
): ManagerStateEffect<ManagerOpenAsk> {
  return findOpenAsks({ db, ...read });
}

export function readManagerActiveTasks(
  db: ScopedDatabase,
  read: ManagerRead,
): ManagerStateEffect<ManagerActiveTask> {
  return findActiveTasks({ db, ...read });
}

export function readManagerActiveAutomations(
  db: ScopedDatabase,
  read: ManagerRead,
): ManagerStateEffect<ManagerActiveAutomation> {
  return findActiveAutomations({ db, ...read });
}

export function readManagerWakeup(
  db: ScopedDatabase,
  read: { readonly managerId: string; readonly dueSince: Date },
): Effect.Effect<Option.Option<ManagerWakeup>, StoreFailure, DatabaseServices> {
  return findBookedWakeup({ db, ...read });
}
