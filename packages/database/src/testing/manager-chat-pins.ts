import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Database } from "../core/query.js";
import { MESSAGE_AGENT } from "../models/manager-chat-reactions.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { message } from "../schemas/message.js";

export const messagePinsOf = (agentId: string) =>
  Database.use((db) =>
    db
      .select({
        messageId: message.id,
        chatId: message.chatId,
        pinnedByUserId: message.pinnedByUserId,
        pinnedAt: sql<Date>`${message.pinnedAt}`.mapWith(message.pinnedAt),
      })
      .from(message)
      .innerJoin(inboxMessage, eq(inboxMessage.id, message.id))
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .where(and(eq(MESSAGE_AGENT, agentId), isNotNull(message.pinnedAt)))
      .orderBy(desc(message.pinnedAt)),
  );
