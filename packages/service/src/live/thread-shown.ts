import { queryBuilder } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_THREAD_REPLIES_SHOWN } from "@repo/features/manager-threads-live";
import { and, eq, exists, inArray, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { settlesAsk } from "./manager-chat-rows.js";

const LATER_REPLY_TABLE = alias(inboxMessage, "later_reply");

const LATER_REPLY = chatColumnsOf(LATER_REPLY_TABLE);

const OPEN_ASKED_TABLE = alias(inboxMessage, "open_asked_message");

const OPEN_ASKED = chatColumnsOf(OPEN_ASKED_TABLE);

const FROM_ASK_TABLE = alias(inboxMessage, "from_ask_message");

const FROM_ASK = chatColumnsOf(FROM_ASK_TABLE);

const THREAD_MESSAGE_TABLE = alias(inboxMessage, "thread_message");

const THREAD_MESSAGE = chatColumnsOf(THREAD_MESSAGE_TABLE);

export function inThreads(threads: SQL): SQL {
  const messagesWhere = (place: SQL) =>
    queryBuilder
      .select({ id: THREAD_MESSAGE_TABLE.id })
      .from(sql`named_thread`)
      .innerJoin(
        THREAD_MESSAGE_TABLE,
        and(sql`${THREAD_MESSAGE.agentId} = named_thread.agent_id`, place),
      );

  const roots = messagesWhere(sql`${THREAD_MESSAGE.id} = named_thread.root_id`);
  const replies = messagesWhere(sql`${THREAD_MESSAGE.threadRoot} = named_thread.root_id`);

  return sql`${inboxMessage.id} in (with named_thread(agent_id, root_id) as (${threads}) ${roots} union all ${replies})`;
}

const LATER_SHOWN_REPLIES = queryBuilder
  .select({ one: sql`1` })
  .from(LATER_REPLY_TABLE)
  .where(
    and(
      eq(LATER_REPLY.agentId, chatColumns.agentId),
      eq(LATER_REPLY.threadRoot, chatColumns.threadRoot),
      sql`${LATER_REPLY.seq} > ${chatColumns.seq}`,
      sql`not ${settlesAsk(LATER_REPLY_TABLE)}`,
    ),
  )
  .limit(MANAGER_THREAD_REPLIES_SHOWN);

const AMONG_LATEST_REPLIES = sql`(select count(*) from (${LATER_SHOWN_REPLIES}) as later_shown) < ${MANAGER_THREAD_REPLIES_SHOWN}`;

const ASK_KEYED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, chatColumns.agentId), eq(inboxItem.key, chatColumns.id))),
);

function fromOpenAsk(managers: SQL): SQL {
  return inArray(
    inboxMessage.id,
    queryBuilder
      .select({ id: FROM_ASK_TABLE.id })
      .from(inboxItem)
      .innerJoin(
        OPEN_ASKED_TABLE,
        and(
          eq(OPEN_ASKED_TABLE.id, inboxItem.openAskMessageId),
          eq(OPEN_ASKED_TABLE.agentId, inboxItem.agentId),
        ),
      )
      .innerJoin(
        FROM_ASK_TABLE,
        and(
          eq(FROM_ASK.agentId, OPEN_ASKED.agentId),
          eq(FROM_ASK.threadRoot, OPEN_ASKED.threadRoot),
          sql`${FROM_ASK.seq} >= ${OPEN_ASKED.seq}`,
        ),
      )
      .where(
        and(sql`${inboxItem.agentId} in (${managers})`, eq(inboxItem.status, INBOX_STATUS.OPEN)),
      ),
  );
}

export function shownInThread(managers: SQL): SQL | undefined {
  return and(
    sql`not ${settlesAsk(inboxMessage)}`,
    or(isNull(chatColumns.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED, fromOpenAsk(managers)),
  );
}

export const PINNED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(managerChatPin)
    .where(
      and(
        eq(managerChatPin.agentId, chatColumns.agentId),
        eq(managerChatPin.messageId, chatColumns.id),
      ),
    ),
);

function pinnedPlace(agentId: string): SQL {
  return sql`(${or(
    isNull(chatColumns.threadRoot),
    AMONG_LATEST_REPLIES,
    ASK_KEYED,
    fromOpenAsk(sql`${agentId}`),
    PINNED,
  )})`;
}

export function pinnedShown(agentId: string): SQL | undefined {
  return and(sql`not ${settlesAsk(inboxMessage)}`, pinnedPlace(agentId));
}

export function pinnedLeftOut(agentId: string): SQL | undefined {
  return and(sql`not ${settlesAsk(inboxMessage)}`, not(pinnedPlace(agentId)));
}
