import {
  type ChatReact,
  type ChatReactionPicking,
  ChatReactionPickSheet,
  chatReactionGroups,
  chatReactionPills,
  type LongPressGroup,
  type ReactionPill,
  useEmojiTones,
} from "@repo/ui-native";
import { type ReactNode, useCallback, useState } from "react";

interface ReactionOffers {
  readonly reactions: readonly ReactionPill[] | undefined;
  readonly groups: readonly LongPressGroup[];
}

const NO_OFFERS: ReactionOffers = { reactions: undefined, groups: [] };

export interface ReactionOffering {
  readonly offersOf: (messageId: string) => ReactionOffers;
  readonly sheet: ReactNode;
}

export function useReactionOffers(
  marksOf: (messageId: string) => ChatReactionPicking | undefined,
  react: ChatReact,
): ReactionOffering {
  const { tones } = useEmojiTones();
  const [picking, setPicking] = useState<string | undefined>(undefined);
  const [opened, setOpened] = useState(false);
  const picked = picking === undefined ? undefined : marksOf(picking);

  if (picked !== undefined && !opened) setOpened(true);

  const offersOf = useCallback(
    (messageId: string): ReactionOffers => {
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
