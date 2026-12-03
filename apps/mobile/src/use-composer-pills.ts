// use-composer-pills.ts -- a composer's field of pills with its `@` offer, held the one way for every composer: the field's words and files as pills, what an `@` offers in its place handed to the field's native list as trees, and each press it sends back acted on against what was offered for the same words.

import type { ProductKeySurface } from "@repo/features/analytics";
import { type ComposerPills, type OfferPress, offerPressed, useOfferTrees } from "@repo/ui-native";
import type { AttachedPictures } from "./use-attached-pictures.js";
import {
  type MentionsOffered,
  type MentionsState,
  useComposerMentions,
} from "./use-mention-offer.js";
import { usePillField } from "./use-pill-field.js";

/**
 * The field's pills with what an `@` offers handed to its native list: the
 * `@` word's offer, none while a `/` offers its skills instead, and a bare
 * `@`'s, held while the field holds the keyboard, which the list stands the
 * moment an `@` is typed; a press comes back by the words it answered and
 * acts only on what was offered for them (`offerPressed`).
 */
function useMentionPills(
  pills: ComposerPills,
  mentions: MentionsState,
  offering: boolean,
): ComposerPills {
  const offered: MentionsOffered | undefined = offering ? mentions.offered : undefined;
  const trees = useOfferTrees(offered, offering ? mentions.bare : undefined);

  // Note that a press acts only where its words are those typed now, never the deferred search's alone, so no pick lands on a row of words already moved past.
  const onPress = (press: OfferPress) => {
    if (press.query === mentions.typed) offerPressed(press, offered);
  };

  return { ...pills, offer: { trees, onPress } };
}

/**
 * The pills of a composer whose words are `words` and whose files are
 * `pictures` (`usePillField`), with what an `@` typed there offers in
 * `place` (`useComposerMentions`); none is offered while `offering` is
 * false, as while a `/` offers its skills in the `@`'s stead; and which
 * composer it is, `keySurface`, told with its keys' lag (`key:lag`). Every
 * composer's field reads its `@` through this one door: the agent's box,
 * a Manager's thread, the Inbox's, New agent and New task.
 */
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
