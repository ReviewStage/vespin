import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { type ItemMarked, selectItemMarks, selectSyncApplied } from "@repo/host/app-state-reads";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import type { ChatReactionPicking } from "@repo/ui-native";

import { useCallback, useMemo } from "react";
import { useChatReact } from "../agents/use-chat-react.js";
import { type ReactionOffering, useReactionOffers } from "../agents/use-reaction-offers.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";
import { useAppState } from "../host/use-app-state.js";

const NO_ITEMS: readonly string[] = [];

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ItemMarks {
  readonly marksOf: (messageId: string) => ChatReactionPicking | undefined;
  readonly react: ReturnType<typeof useChatReact>["react"];
}

export function useItemMarks(itemIds: readonly string[], agentId: string): ItemMarks {
  const acts = useHostActs();
  const applied = useAppState(SELECT_MESSAGES_APPLIED);
  const followed = applied === true ? itemIds : NO_ITEMS;

  useLiveFollows(followed, (itemId) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW]({
      kind: POOL_KIND.MESSAGE,
      index: POOL_INDEX.ITEM,
      value: itemId,
    }),
  );

  const select = useMemo(() => selectItemMarks(followed), [followed]);
  const marked = useAppState(select);
  const reacting = useChatReact(agentId);

  const drawn = useMemo(() => {
    const held: ItemMarked = marked ?? new Map();
    const laid = reacting.drawn([...held.values()]);

    return new Map([...held.keys()].map((rowId, at) => [rowId, laid[at]] as const));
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
