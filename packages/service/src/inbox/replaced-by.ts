import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import type { InboxReplacement } from "@repo/features/inbox-wire";
import { type AnyColumn, getTableName, type SQL, sql } from "drizzle-orm";

export const REPLACED_IN_THREAD = "Asked again later in this thread.";

const ITEMS = getTableName(inboxItem);

const MESSAGES = getTableName(inboxMessage);

const REPLACED = ITEMS;

const REPLACING = "replacing_item";

const NAMED = "replaced_chat_message";

const SIBLING = "replacing_chat_message";

function at(table: string, column: AnyColumn): SQL {
  return sql`${sql.identifier(table)}.${sql.identifier(column.name)}`;
}

function chatThreadOf(table: string): SQL {
  return sql`coalesce(${at(table, inboxMessage.threadRoot)}, ${at(table, inboxMessage.chatId)})`;
}

export const REPLACED_BY = sql<InboxReplacement | null>`case when ${at(REPLACED, inboxItem.closedReason)} = ${REPLACED_IN_THREAD} then (
  select jsonb_build_object('id', ${at(REPLACING, inboxItem.id)}, 'key', ${at(REPLACING, inboxItem.key)}, 'title', ${at(REPLACING, inboxItem.title)})
  from ${sql.identifier(ITEMS)} as ${sql.identifier(REPLACING)}
  inner join ${sql.identifier(MESSAGES)} as ${sql.identifier(SIBLING)}
    on ${at(SIBLING, inboxMessage.agentId)} = ${at(REPLACING, inboxItem.agentId)}
    and ${at(SIBLING, inboxMessage.chatId)} = ${at(REPLACING, inboxItem.key)}
  inner join ${sql.identifier(MESSAGES)} as ${sql.identifier(NAMED)}
    on ${at(NAMED, inboxMessage.agentId)} = ${at(REPLACED, inboxItem.agentId)}
    and ${at(NAMED, inboxMessage.chatId)} = ${at(REPLACED, inboxItem.key)}
    and ${chatThreadOf(NAMED)} = ${chatThreadOf(SIBLING)}
  where ${at(REPLACING, inboxItem.userId)} = ${at(REPLACED, inboxItem.userId)}
    and ${at(REPLACING, inboxItem.agentId)} = ${at(REPLACED, inboxItem.agentId)}
    and ${at(REPLACING, inboxItem.id)} <> ${at(REPLACED, inboxItem.id)}
    and ${at(REPLACING, inboxItem.postedAt)} >= ${at(REPLACED, inboxItem.settledAt)}
    and ${at(SIBLING, inboxMessage.seq)} > ${at(NAMED, inboxMessage.seq)}
  order by ${at(REPLACING, inboxItem.postedAt)} asc, ${at(SIBLING, inboxMessage.seq)} asc
  limit 1
) end`;

const ASKED_IN = "item_chat_message";

export const CHAT_THREAD = sql<string | null>`(
  select ${chatThreadOf(ASKED_IN)}
  from ${sql.identifier(MESSAGES)} as ${sql.identifier(ASKED_IN)}
  where ${at(ASKED_IN, inboxMessage.agentId)} = ${at(REPLACED, inboxItem.agentId)}
    and ${at(ASKED_IN, inboxMessage.chatId)} = ${at(REPLACED, inboxItem.key)}
)`;
