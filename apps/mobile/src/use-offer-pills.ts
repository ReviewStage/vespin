// use-offer-pills.ts -- a composer's field of pills handed what its `@` and its `/` offer as the trees its native list draws, so the list stands on the keystroke itself, and the presses it sends back acted on against what was offered for the same mark and words.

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
import type { MentionsState } from "./use-mention-offer.js";
import type { SkillsState } from "./use-skill-offer.js";

/**
 * The field's pills with what an `@` and a `/` offer handed to its native
 * list: the word's offer, an `@` word's first, since its words may hold a
 * `/`, as the field reads it; and a bare `@`'s and a bare `/`'s, held once
 * the field has settled into the keyboard, which the list stands the moment
 * one is typed. A press comes back by the mark and words it answered and
 * acts only on what was offered for the words typed now (`offerPressed`).
 */
export function useOfferPills(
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
