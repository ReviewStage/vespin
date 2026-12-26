import type { AgentMessageReaction } from "./agent-wire.js";
import type { ManagerChatReactionCount } from "./manager-chat-live.js";
import type { ManagerFace } from "./manager-face.js";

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

export const NO_MESSAGE_REACTIONS: MessageReactions = new Map();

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

export function reactionCountOf({
  kind,
  emoji,
  reactors,
}: MessageReactionShown): ManagerChatReactionCount {
  return {
    kind,
    emoji,
    count: reactors.length,
    reacted: false,
    by: reactors.map(({ name }) => name),
  };
}
