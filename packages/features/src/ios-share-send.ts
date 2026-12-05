import type {
  AgentChatSendParams,
  AgentInboxMessageParams,
  AgentMessageParams,
  AgentStartParams,
} from "./agent-view.js";
import type { AgentAttachment } from "./agent-wire.js";
import { SHARE_DESTINATION_KIND, type ShareDestination } from "./ios-share-wire.js";

export const SHARE_SEND_KIND = {
  MANAGER_CHAT: "manager-chat",
  AGENT_MESSAGE: "agent-message",
  THREAD_REPLY: "thread-reply",
  TASK_AGENT: "task-agent",
} as const;

export type ShareSend =
  | { readonly kind: typeof SHARE_SEND_KIND.MANAGER_CHAT; readonly params: AgentChatSendParams }
  | { readonly kind: typeof SHARE_SEND_KIND.AGENT_MESSAGE; readonly params: AgentMessageParams }
  | { readonly kind: typeof SHARE_SEND_KIND.THREAD_REPLY; readonly params: AgentInboxMessageParams }
  | { readonly kind: typeof SHARE_SEND_KIND.TASK_AGENT; readonly params: AgentStartParams };

export interface ShareSendTo {
  readonly to: string;
  readonly send: ShareSend;
}

export interface ShareSendSource {
  readonly to: readonly string[];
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
    case SHARE_DESTINATION_KIND.TASK:
      return {
        kind: SHARE_SEND_KIND.TASK_AGENT,
        params: {
          taskId: row.id,
          idempotencyKey: clientKey,
          ...(source.text === "" ? { blank: true } : { prompt: source.text }),
          ...(source.attachments.length === 0
            ? undefined
            : { attachments: [...source.attachments] }),
        },
      };
  }
}

export function shareSendsOf(source: ShareSendSource): readonly ShareSendTo[] {
  return source.to.flatMap((to): readonly ShareSendTo[] => {
    const row = source.rows.find((each) => each.id === to);

    return row === undefined ? [] : [{ to, send: rowSend(row, source) }];
  });
}
