import {
  INBOX_ASK_STATUS,
  INBOX_ASK_STATUS_MOVES,
  INBOX_STATUS,
  INBOX_STATUS_MOVES,
  statusesMovingTo,
} from "@repo/features/inbox-wire";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";

type SettleEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const ASK_STATUS = sql<string>`${inboxMessage.ask} ->> 'status'`;

const INBOX_SETTLED_REASON = {
  TASK_DONE: "Its task is done.",
  TASK_CANCELED: "Its task was canceled.",
  AGENT_ARCHIVED: "Its agent was archived.",
} as const;

type InboxSettledReason = (typeof INBOX_SETTLED_REASON)[keyof typeof INBOX_SETTLED_REASON];

function taskSettledReason(status: TaskStatus): InboxSettledReason | undefined {
  if (status === TASK_STATUS.DONE) return INBOX_SETTLED_REASON.TASK_DONE;

  if (status === TASK_STATUS.CANCELED) return INBOX_SETTLED_REASON.TASK_CANCELED;

  return undefined;
}

const SETTLE_BY = { TASK: "task", AGENTS: "agents" } as const;

const SettleRequestSchema = Schema.Struct({
  by: Schema.Literals(Object.values(SETTLE_BY)),
  ids: Schema.Array(Schema.String),
  reason: Schema.String,
  now: Schema.Date,
});

const closeOpenItems = SqlSchema.findAll({
  Request: SettleRequestSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ by, ids, reason, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.CLOSED,
          closedReason: reason,
          closedBy: null,
          settledAt: now,
          openAskMessageId: null,
        })
        .where(
          and(
            by === SETTLE_BY.TASK
              ? inArray(inboxItem.taskId, ids)
              : inArray(inboxItem.agentId, ids),
            inArray(inboxItem.status, statusesMovingTo(INBOX_STATUS_MOVES, INBOX_STATUS.CLOSED)),
            or(isNotNull(inboxItem.openAskMessageId), eq(inboxItem.needsReply, true)),
          ),
        )
        .returning({ id: inboxItem.id }),
    ),
});

const withdrawOpenAsks = SqlSchema.void({
  Request: Schema.Struct({
    itemIds: Schema.Array(Schema.String),
    reason: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ itemIds, reason, now }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({
          ask: sql`${inboxMessage.ask} || jsonb_build_object('status', ${INBOX_ASK_STATUS.WITHDRAWN}::text, 'withdrawnReason', ${reason}::text, 'withdrawnAt', ${now.getTime()}::bigint)`,
        })
        .where(
          and(
            inArray(inboxMessage.itemId, itemIds),
            inArray(
              ASK_STATUS,
              statusesMovingTo(INBOX_ASK_STATUS_MOVES, INBOX_ASK_STATUS.WITHDRAWN, [
                INBOX_ASK_STATUS.OPEN,
              ]),
            ),
          ),
        ),
    ),
});

function settle(
  by: (typeof SETTLE_BY)[keyof typeof SETTLE_BY],
  ids: readonly string[],
  reason: InboxSettledReason,
  now: Date,
): SettleEffect<number> {
  if (ids.length === 0) return Effect.succeed(0);

  return Effect.gen(function* () {
    const closed = yield* closeOpenItems({ by, ids, reason, now });

    if (closed.length === 0) return 0;
    yield* withdrawOpenAsks({ itemIds: closed.map(({ id }) => id), reason, now });

    return closed.length;
  });
}

export function settleTaskInboxItems(
  taskId: string,
  status: TaskStatus,
  now: Date,
): SettleEffect<number> {
  const reason = taskSettledReason(status);

  return reason === undefined ? Effect.succeed(0) : settle(SETTLE_BY.TASK, [taskId], reason, now);
}

export function settleAgentInboxItems(
  agentIds: readonly string[],
  now: Date,
): SettleEffect<number> {
  return settle(SETTLE_BY.AGENTS, agentIds, INBOX_SETTLED_REASON.AGENT_ARCHIVED, now);
}
