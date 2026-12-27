import { desc, eq } from "drizzle-orm";
import { Database } from "../core/query.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";

export const messagePinsOf = (agentId: string) =>
  Database.use((db) =>
    db
      .select({
        messageId: inboxMessage.id,
        chatId: inboxMessage.chatId,
        pinnedByUserId: managerChatPin.pinnedByUserId,
        pinnedAt: managerChatPin.pinnedAt,
      })
      .from(managerChatPin)
      .innerJoin(inboxMessage, eq(inboxMessage.id, managerChatPin.inboxMessageId))
      .where(eq(managerChatPin.agentId, agentId))
      .orderBy(desc(managerChatPin.pinnedAt)),
  );
