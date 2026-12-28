import type { DeckPass } from "@repo/features/inbox-deck-model";
import {
  CARD_STACK_LOOK,
  Card,
  CardStack,
  type CardStackAct,
  type CardStackLook,
  EmptyState,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";

const FOCUS_CAUGHT_UP_WORDS = {
  KEY: "caught-up",
  STACK: "Inbox cards",
  TITLE: "All caught up",
  PREVIOUS: "Previous card",
  DONE: "Done",
  REVIEW: "Review",
  CLEARED: "done",
  SKIPPED: "skipped",
} as const;

export function focusTallyWords({ done, skipped }: Pick<DeckPass, "done" | "skipped">): string {
  const parts = [
    ...(done > 0 ? [`${String(done)} ${FOCUS_CAUGHT_UP_WORDS.CLEARED}`] : []),
    ...(skipped > 0 ? [`${String(skipped)} ${FOCUS_CAUGHT_UP_WORDS.SKIPPED}`] : []),
  ];

  return parts.join(" · ");
}

export function focusReviewWords(skipped: number): string {
  return `${FOCUS_CAUGHT_UP_WORDS.REVIEW} ${String(skipped)} ${FOCUS_CAUGHT_UP_WORDS.SKIPPED}`;
}

export function FocusCaughtUp({
  pass,
  back,
  onReview,
  onDone,
  holdsKeys,
  look,
}: {
  pass: Pick<DeckPass, "done" | "skipped">;
  back: (() => void) | undefined;
  onReview: () => void;
  onDone: () => void;
  holdsKeys: () => boolean;
  look?: CardStackLook | undefined;
}): React.JSX.Element {
  const review = pass.skipped > 0 ? focusReviewWords(pass.skipped) : undefined;
  const tally = focusTallyWords(pass);
  const phone = look === CARD_STACK_LOOK.PHONE;

  const caughtUp = (
    <EmptyState icon={<GLYPH.DONE />} title={FOCUS_CAUGHT_UP_WORDS.TITLE}>
      {tally === "" ? undefined : tally}
    </EmptyState>
  );

  const acts: readonly CardStackAct[] = [
    ...(review === undefined
      ? []
      : [{ label: review, icon: phone ? undefined : <GLYPH.GO_BACK />, onAct: onReview }]),
    {
      label: FOCUS_CAUGHT_UP_WORDS.DONE,
      icon: phone ? undefined : <GLYPH.DONE />,
      primary: true,
      onAct: onDone,
    },
  ];

  return (
    <CardStack
      label={FOCUS_CAUGHT_UP_WORDS.STACK}
      cardKey={FOCUS_CAUGHT_UP_WORDS.KEY}
      place={undefined}
      previous={{ label: FOCUS_CAUGHT_UP_WORDS.PREVIOUS, onStep: back }}
      next={{ label: FOCUS_CAUGHT_UP_WORDS.DONE, onStep: undefined }}
      acts={acts}
      holdsKeys={holdsKeys}
      look={look}
    >
      {phone ? caughtUp : <Card>{caughtUp}</Card>}
    </CardStack>
  );
}
