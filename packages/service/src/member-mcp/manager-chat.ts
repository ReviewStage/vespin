import type { DatabaseServices } from "@repo/database/core/query";
import type { ManagerChatReadingAsked } from "@repo/features/manager-chat-reading-wire";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { Effect } from "effect";
import { agentToolRejected, orStoreRefusal } from "../agents/agent-tools.js";
import {
  MANAGER_CHAT_READING_REFUSAL,
  readManagerChatAsMember,
} from "../agents/manager-chat-reading.js";
import { ACTION_RESULT_STATUS, type WireRecord } from "../core.js";

export const MEMBER_MANAGER_CHAT_REFUSAL = {
  NO_MANAGER: `Not read: the member sees no Manager of that id; ${MEMBER_MCP_TOOL.LIST_AGENTS} names their agents, and ${MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT} reads a coding agent.`,
  NO_THREAD: `Not read: that Manager's chat holds no message of that id; ${MEMBER_MCP_TOOL.READ_MANAGER_CHAT} without threadRoot names its messages.`,
} as const;

export function readManagerChatOfMember(
  userId: string,
  agentId: string,
  asked: ManagerChatReadingAsked,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return orStoreRefusal(
    Effect.map(
      readManagerChatAsMember(userId, agentId, asked),
      (reading): WireRecord =>
        "refused" in reading
          ? agentToolRejected(
              reading.refused === MANAGER_CHAT_READING_REFUSAL.NO_MANAGER
                ? MEMBER_MANAGER_CHAT_REFUSAL.NO_MANAGER
                : MEMBER_MANAGER_CHAT_REFUSAL.NO_THREAD,
            )
          : { status: ACTION_RESULT_STATUS.ACCEPTED, ...reading.read },
    ),
  );
}
