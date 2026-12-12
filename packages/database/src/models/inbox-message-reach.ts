import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, or, type SQL } from "drizzle-orm";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { agentReachableBy, itemVisibleTo } from "./workspace-store.js";

export interface InboxMessagePlace {
  readonly agentId: string;
  readonly chatId: string;
  readonly rowId: string | null;
}

function ofChat(userId: string, agentId: string, chatId: string): SQL | undefined {
  return and(
    eq(inboxMessage.agentId, agentId),
    eq(inboxMessage.chatId, chatId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
  );
}

function ofItemRow(userId: string, agentId: string, rowId: string): SQL | undefined {
  return and(eq(inboxMessage.id, rowId), eq(inboxItem.agentId, agentId), itemVisibleTo(userId));
}

export function inboxMessageReachableBy(
  userId: string,
  { agentId, chatId, rowId }: InboxMessagePlace,
): SQL | undefined {
  return or(
    ofChat(userId, agentId, chatId),
    rowId === null ? undefined : ofItemRow(userId, agentId, rowId),
  );
}
