import { queryBuilder } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_THREAD_REPLIES_SHOWN } from "@repo/features/manager-threads-live";
import { and, eq, exists, isNull, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { settlesAsk } from "./manager-chat-rows.js";

const LATER_REPLY_TABLE = alias(inboxMessage, "later_reply");

const LATER_REPLY = chatColumnsOf(LATER_REPLY_TABLE);

const OPEN_ASKED_TABLE = alias(inboxMessage, "open_asked_message");

const OPEN_ASKED = chatColumnsOf(OPEN_ASKED_TABLE);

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

export const AMONG_LATEST_REPLIES = sql`(select count(*) from (${LATER_SHOWN_REPLIES}) as later_shown) < ${MANAGER_THREAD_REPLIES_SHOWN}`;

export const ASK_KEYED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, chatColumns.agentId), eq(inboxItem.key, chatColumns.id))),
);

export const FROM_OPEN_ASK = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .innerJoin(OPEN_ASKED_TABLE, eq(OPEN_ASKED_TABLE.id, inboxItem.openAskMessageId))
    .where(
      and(
        eq(inboxItem.agentId, chatColumns.agentId),
        eq(inboxItem.status, INBOX_STATUS.OPEN),
        eq(OPEN_ASKED_TABLE.agentId, chatColumns.agentId),
        eq(OPEN_ASKED.threadRoot, chatColumns.threadRoot),
        sql`${OPEN_ASKED.seq} <= ${chatColumns.seq}`,
      ),
    ),
);

export const SHOWN_IN_THREAD = and(
  sql`not ${settlesAsk(inboxMessage)}`,
  or(isNull(chatColumns.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED, FROM_OPEN_ASK),
);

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

const PINNED_PLACE = sql`(${or(
  isNull(chatColumns.threadRoot),
  AMONG_LATEST_REPLIES,
  ASK_KEYED,
  FROM_OPEN_ASK,
  PINNED,
)})`;

export const PINNED_SHOWN = and(sql`not ${settlesAsk(inboxMessage)}`, PINNED_PLACE);

export const PINNED_LEFT_OUT = and(sql`not ${settlesAsk(inboxMessage)}`, not(PINNED_PLACE));
