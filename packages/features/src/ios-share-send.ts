import type {
  AgentChatSendParams,
  AgentInboxMessageParams,
  AgentMessageParams,
} from "./agent-view.js";
import type { AgentAttachment } from "./agent-wire.js";
import { SHARE_DESTINATION_KIND, type ShareDestination } from "./ios-share-wire.js";

export const SHARE_SEND_KIND = {
  MANAGER_CHAT: "manager-chat",
  AGENT_MESSAGE: "agent-message",
  THREAD_REPLY: "thread-reply",
} as const;

export type ShareSend =
  | { readonly kind: typeof SHARE_SEND_KIND.MANAGER_CHAT; readonly params: AgentChatSendParams }
  | { readonly kind: typeof SHARE_SEND_KIND.AGENT_MESSAGE; readonly params: AgentMessageParams }
  | {
      readonly kind: typeof SHARE_SEND_KIND.THREAD_REPLY;
      readonly params: AgentInboxMessageParams;
    };

export interface ShareSendSource {
  readonly to: string;
  readonly rows: readonly ShareDestination[];
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly keyOf: (to: string) => string;
}

function message(source: ShareSendSource) {
  return {
    text: source.text,
    ...(source.attachments.length === 0 ? undefined : { attachments: [...source.attachments] }),
  };
}

function rowSend(row: ShareDestination, source: ShareSendSource): ShareSend {
  const clientKey = source.keyOf(row.id);

  switch (row.kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
      return {
        kind: SHARE_SEND_KIND.MANAGER_CHAT,
        params: { agentId: row.id, ...message(source), clientKey },
      };
    case SHARE_DESTINATION_KIND.AGENT:
      return {
        kind: SHARE_SEND_KIND.AGENT_MESSAGE,
        params: { agentId: row.id, ...message(source), clientKey },
      };
    case SHARE_DESTINATION_KIND.THREAD:
      return {
        kind: SHARE_SEND_KIND.THREAD_REPLY,
        params: { itemId: row.id, ...message(source), clientKey },
      };
  }
}

export function shareSendOf(source: ShareSendSource): ShareSend | undefined {
  const row = source.rows.find((each) => each.id === source.to);

  return row === undefined ? undefined : rowSend(row, source);
}
