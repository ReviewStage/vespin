// use-composer-pills.ts -- a composer's field of pills with its `@` and `/` offers, held the one way for every composer: the field's words and files as pills, what an `@` or a `/` offers in its place handed to the field's native list as trees, and each press it sends back acted on against what was offered for the same mark and words.

import type { ProductKeySurface } from "@repo/features/analytics";
import type { TasksSkillsParams } from "@repo/features/tasks-view";
import {
  type ComposerPills,
  OFFER_SIGIL,
  type OfferedWord,
  type OfferPress,
  offerPressed,
  skillSource,
  useOfferTrees,
} from "@repo/ui-native";
import { useMemo } from "react";
import type { AttachedPictures } from "./use-attached-pictures.js";
import { type MentionsState, useComposerMentions } from "./use-mention-offer.js";
import { usePillField } from "./use-pill-field.js";
import { type SkillsState, useSkillOffer } from "./use-skill-offer.js";

/**
 * The field's pills with what an `@` and a `/` offer handed to its native
 * list: the word's offer, an `@` word's first, since its words may hold a
 * `/`, as the field reads it; and a bare `@`'s and a bare `/`'s, held once
 * the field has settled into the keyboard, which the list stands the moment
 * one is typed. A press comes back by the mark and words it answered and
 * acts only on what was offered for the words typed now (`offerPressed`).
 */
function useOfferPills(
  pills: ComposerPills,
  mentions: MentionsState,
  skills: SkillsState,
): ComposerPills {
  const mentionOffered = mentions.offered;
  const skillOffered = skills.offered;

  const skillShown = useMemo(
    () => (skillOffered === undefined ? undefined : skillSource(skillOffered)),
    [skillOffered],
  );

  const current = useMemo((): OfferedWord | undefined => {
    if (mentionOffered !== undefined) return { sigil: OFFER_SIGIL.MENTION, source: mentionOffered };

    return skillShown === undefined ? undefined : { sigil: OFFER_SIGIL.SKILL, source: skillShown };
  }, [mentionOffered, skillShown]);

  const skillBare = skills.bare;

  const skillHeld = useMemo(
    () => (skillBare === undefined ? undefined : skillSource(skillBare)),
    [skillBare],
  );

  const trees = useOfferTrees(current, { mention: mentions.bare, skill: skillHeld });

  // Note that a press acts only where its words are those typed now, never the deferred search's alone, so no pick lands on a row of words already moved past.
  const onPress = (press: OfferPress) => {
    const typed = press.sigil === OFFER_SIGIL.SKILL ? skills.typed : mentions.typed;

    if (press.query !== typed) return;

    offerPressed(press, {
      mention: mentionOffered,
      skill:
        skillOffered === undefined || skillShown === undefined
          ? undefined
          : { ...skillShown, pick: skillOffered.pick },
    });
  };

  return { ...pills, offer: { trees, onPress } };
}

/**
 * The pills of a composer whose words are `words` and whose files are
 * `pictures` (`usePillField`), with what an `@` typed there offers in
 * `place` (`useComposerMentions`) and what a `/` offers from `skills`'
 * place (`useSkillOffer`), none where it offers none; and which composer
 * it is, `keySurface`, told with its keys' lag (`key:lag`). Every composer's
 * field reads its `@` and its `/` through this one door: the agent's box,
 * a Manager's thread, the Inbox's, New agent and New task.
 */
export function useComposerPills(
  field: {
    readonly words: string;
    readonly onWords: (words: string) => void;
    readonly pictures: Pick<AttachedPictures, "attached" | "detach">;
  },
  place: Parameters<typeof useComposerMentions>[0],
  skills: TasksSkillsParams | undefined,
  keySurface: ProductKeySurface,
): ComposerPills {
  const pillField = usePillField(field.words, field.onWords, field.pictures);
  const mentions = useComposerMentions(place, pillField.mentions);

  const offered = useSkillOffer(
    field.words,
    field.onWords,
    skills,
    pillField.mentions.focused === true,
  );

  return { ...useOfferPills(pillField.pills, mentions, offered), keySurface };
}
