import type { ProductKeySurface } from "@repo/features/analytics";
import { type ComposerPills, type OfferPress, offerPressed, useOfferTrees } from "@repo/ui-native";
import type { AttachedPictures } from "./use-attached-pictures.js";
import {
  type MentionsOffered,
  type MentionsState,
  useComposerMentions,
} from "./use-mention-offer.js";
import { usePillField } from "./use-pill-field.js";

function useMentionPills(
  pills: ComposerPills,
  mentions: MentionsState,
  offering: boolean,
): ComposerPills {
  const offered: MentionsOffered | undefined = offering ? mentions.offered : undefined;
  const trees = useOfferTrees(offered, offering ? mentions.bare : undefined);

  const onPress = (press: OfferPress) => {
    if (press.query === mentions.typed) offerPressed(press, offered);
  };

  return { ...pills, offer: { trees, onPress } };
}

export function useComposerPills(
  field: {
    readonly words: string;
    readonly onWords: (words: string) => void;
    readonly pictures: Pick<AttachedPictures, "attached" | "detach">;
  },
  place: Parameters<typeof useComposerMentions>[0],
  offering: boolean,
  keySurface: ProductKeySurface,
): ComposerPills {
  const pillField = usePillField(field.words, field.onWords, field.pictures);
  const mentions = useComposerMentions(place, pillField.mentions);

  return { ...useMentionPills(pillField.pills, mentions, offering), keySurface };
}
