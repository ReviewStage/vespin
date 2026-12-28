import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { type ItemMarked, selectItemMarks, selectSyncApplied } from "@repo/host/app-state-reads";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import {
  type ChatReactionPicking,
  ChatReactionPickSheet,
  chatReactionGroups,
  chatReactionPills,
  type LongPressGroup,
  type ReactionPill,
  useEmojiTones,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useChatReact } from "../agents/use-chat-react.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";

const NO_ITEMS: readonly string[] = [];

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ItemMarks {
  readonly marksOf: (messageId: string) => ChatReactionPicking | undefined;
  readonly react: ReturnType<typeof useChatReact>["react"];
}

export function useItemMarks(itemIds: readonly string[], agentId: string): ItemMarks {
  const acts = useHostActs();
  const { data: applied } = useQuery({ ...appStateQuery, select: SELECT_MESSAGES_APPLIED });
  const followed = applied === true ? itemIds : NO_ITEMS;

  useLiveFollows(followed, (itemId) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW]({
      kind: POOL_KIND.MESSAGE,
      index: POOL_INDEX.ITEM,
      value: itemId,
    }),
  );

  const select = useMemo(() => selectItemMarks(followed), [followed]);
  const { data: marked } = useQuery({ ...appStateQuery, select });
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

interface ItemReactionOffers {
  readonly reactions: readonly ReactionPill[] | undefined;
  readonly groups: readonly LongPressGroup[];
}

const NO_OFFERS: ItemReactionOffers = { reactions: undefined, groups: [] };

export interface ItemReactions {
  readonly offersOf: (messageId: string) => ItemReactionOffers;
  readonly sheet: ReactNode;
}

export function useItemReactions(itemId: string, agentId: string): ItemReactions {
  const itemIds = useMemo(() => [itemId], [itemId]);
  const { marksOf, react } = useItemMarks(itemIds, agentId);
  const { tones } = useEmojiTones();
  const [picking, setPicking] = useState<string | undefined>(undefined);
  const [opened, setOpened] = useState(false);
  const picked = picking === undefined ? undefined : marksOf(picking);

  if (picked !== undefined && !opened) setOpened(true);

  const offersOf = useCallback(
    (messageId: string): ItemReactionOffers => {
      const marked = marksOf(messageId);

      return marked === undefined
        ? NO_OFFERS
        : {
            reactions: chatReactionPills(marked, react),
            groups: chatReactionGroups(marked, react, tones, () => setPicking(messageId)),
          };
    },
    [marksOf, react, tones],
  );

  const sheet = opened ? (
    <ChatReactionPickSheet picking={picked} react={react} onDone={() => setPicking(undefined)} />
  ) : null;

  return { offersOf, sheet };
}
