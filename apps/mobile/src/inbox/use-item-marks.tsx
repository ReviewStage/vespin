import { useItemMarked } from "@repo/host/react";
import type { ChatReactionPicking } from "@repo/ui-native";

import { useCallback, useMemo } from "react";
import { useChatReact } from "../agents/use-chat-react.js";
import { type ReactionOffering, useReactionOffers } from "../agents/use-reaction-offers.js";

export interface ItemMarks {
  readonly marksOf: (messageId: string) => ChatReactionPicking | undefined;
  readonly react: ReturnType<typeof useChatReact>["react"];
}

export function useItemMarks(itemIds: readonly string[], agentId: string): ItemMarks {
  const marked = useItemMarked(itemIds);
  const reacting = useChatReact(agentId);

  const drawn = useMemo(() => {
    const laid = reacting.drawn([...marked.values()]);

    return new Map([...marked.keys()].map((rowId, at) => [rowId, laid[at]] as const));
  }, [marked, reacting]);

  const marksOf = useCallback(
    (messageId: string): ChatReactionPicking | undefined => {
      const message = drawn.get(messageId);

      return message === undefined
        ? undefined
        : { messageId: message.id, reactions: message.reactions ?? [] };
    },
    [drawn],
  );

  return useMemo(() => ({ marksOf, react: reacting.react }), [marksOf, reacting.react]);
}

export function useItemReactions(itemId: string, agentId: string): ReactionOffering {
  const itemIds = useMemo(() => [itemId], [itemId]);
  const { marksOf, react } = useItemMarks(itemIds, agentId);

  return useReactionOffers(marksOf, react);
}
