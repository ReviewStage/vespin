import type { AgentMessageReaction } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { createContext } from "react";

export interface MessageReactor {
  readonly agentId: string;
  readonly name: string;
  readonly model: string | undefined;
  readonly face: ManagerFace | undefined;
}

export interface MessageReactionShown {
  readonly kind: string;
  readonly emoji: string;
  readonly reactors: readonly MessageReactor[];
}

export type MessageReactions = ReadonlyMap<string, readonly MessageReactionShown[]>;

const NO_MESSAGE_REACTIONS: MessageReactions = new Map();

export const MessageReactionsOn = createContext<MessageReactions>(NO_MESSAGE_REACTIONS);

export function messageReactionsOf(
  given: readonly AgentMessageReaction[] | undefined,
): MessageReactions {
  if (given === undefined || given.length === 0) return NO_MESSAGE_REACTIONS;
  const shown = new Map<string, Map<string, MessageReactionShown>>();

  for (const { messageId, kind, emoji, agentId, name, model, face } of given) {
    const kinds = shown.get(messageId) ?? new Map<string, MessageReactionShown>();
    const standing = kinds.get(kind);
    kinds.set(kind, {
      kind,
      emoji,
      reactors: [...(standing?.reactors ?? []), { agentId, name, model, face }],
    });
    shown.set(messageId, kinds);
  }

  return new Map([...shown].map(([messageId, kinds]) => [messageId, [...kinds.values()]]));
}
