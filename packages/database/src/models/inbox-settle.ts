import {
  INBOX_ASK_STATUS,
  INBOX_ASK_STATUS_MOVES,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  INBOX_STATUS_MOVES,
  type InboxSettledReason,
  statusesMovingTo,
} from "@repo/features/inbox-wire";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import type { CloseNotice } from "../storage-vocabulary.js";
import { completeLaterItemsOn } from "./later-items.js";

type InboxSettlement =
  | { readonly status: typeof INBOX_STATUS.OPEN; readonly openAskMessageId: string | null }
  | {
      readonly status: typeof INBOX_STATUS.ANSWERED;
      readonly answerKey: string;
      readonly answeredBy: string;
      readonly settledAt: Date;
    }
  | {
      readonly status: typeof INBOX_STATUS.CLOSED;
      readonly answerKey: string | null;
      readonly closedBy: string | null;
      readonly closedReason: string | null;
      readonly closeNotice?: CloseNotice | null;
      readonly settledAt: Date;
    };

const UNSETTLED = {
  answerKey: null,
  answeredBy: null,
  closedReason: null,
  closedBy: null,
  closeNotice: null,
  settledAt: null,
  openAskMessageId: null,
} as const;

export function settlementColumns(settlement: InboxSettlement) {
  return { ...UNSETTLED, ...settlement };
}

type SettleEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const ASK_STATUS = sql<string>`${inboxMessage.ask} ->> 'status'`;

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
          ...settlementColumns({
            status: INBOX_STATUS.CLOSED,
            answerKey: null,
            closedBy: null,
            closedReason: reason,
            settledAt: now,
          }),
          touched: sql`${inboxItem.touched} + 1`,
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

const withdrawOpenAsks = SqlSchema.findAll({
  Request: Schema.Struct({
    itemIds: Schema.Array(Schema.String),
    reason: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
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
        )
        .returning({ id: inboxMessage.id }),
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
    const withdrawn = yield* withdrawOpenAsks({ itemIds: closed.map(({ id }) => id), reason, now });
    yield* completeLaterItemsOn(withdrawn, now);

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
