import type { AgentMessageReaction } from "@repo/features/agent-wire";
import { createContext } from "react";

export interface MessageReactionShown {
  readonly emoji: string;
  readonly names: readonly string[];
}

export type MessageReactions = ReadonlyMap<string, readonly MessageReactionShown[]>;

const NO_MESSAGE_REACTIONS: MessageReactions = new Map();

export const MessageReactionsOn = createContext<MessageReactions>(NO_MESSAGE_REACTIONS);

export function messageReactionsOf(
  given: readonly AgentMessageReaction[] | undefined,
): MessageReactions {
  if (given === undefined || given.length === 0) return NO_MESSAGE_REACTIONS;
  const shown = new Map<string, Map<string, string[]>>();

  for (const reaction of given) {
    const faces = shown.get(reaction.messageId) ?? new Map<string, string[]>();
    faces.set(reaction.emoji, [...(faces.get(reaction.emoji) ?? []), reaction.name]);
    shown.set(reaction.messageId, faces);
  }

  return new Map(
    [...shown].map(([messageId, faces]) => [
      messageId,
      [...faces].map(([emoji, names]) => ({ emoji, names })),
    ]),
  );
}
