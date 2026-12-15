import type { ProductKeySurface } from "@repo/features/analytics";
import { skillCandidate } from "@repo/features/mention-offer";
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
import { type SkillCommands, type SkillsState, useSkillOffer } from "./use-skill-offer.js";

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

  return {
    ...pills,
    bareOffer: mentions.bareSuggestion,
    bareHighlight: mentions.bareHighlight,
    offer: { trees, onPress },
  };
}

export function useComposerPills(
  field: {
    readonly words: string;
    readonly onWords: (words: string) => void;
    readonly pictures: Pick<AttachedPictures, "attached" | "detach"> &
      Partial<Pick<AttachedPictures, "pending">>;
    readonly keptFiles?: ReadonlySet<string> | undefined;
    readonly keptThumbnails?: ReadonlyMap<string, string> | undefined;
  },
  place: Parameters<typeof useComposerMentions>[0],
  skills: TasksSkillsParams | undefined,
  keySurface: ProductKeySurface,
  commands?: SkillCommands | undefined,
  onBlur?: (() => void) | undefined,
): ComposerPills {
  const pillField = usePillField(
    field.words,
    field.onWords,
    field.pictures,
    field.keptFiles,
    onBlur,
    field.keptThumbnails,
  );

  const offered = useSkillOffer(
    field.words,
    field.onWords,
    skills,
    pillField.mentions.focused === true,
    commands,
    pillField.mentions.word !== undefined,
  );

  const known = offered.known;
  const skillRows = useMemo(() => (known ?? []).map(skillCandidate), [known]);

  const mentionSkills = useMemo(
    () => ({ rows: skillRows, reading: offered.reading }),
    [skillRows, offered.reading],
  );

  const mentions = useComposerMentions(place, pillField.mentions, mentionSkills);

  return { ...useOfferPills(pillField.pills, mentions, offered), keySurface };
}
