import type { DeckPass } from "@repo/features/inbox-deck-model";
import { CARD_FLING, Card, CardStack, type CardStackAct, EmptyState } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";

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
  lead,
}: {
  pass: Pick<DeckPass, "done" | "skipped">;
  back: (() => void) | undefined;
  onReview: () => void;
  onDone: () => void;
  holdsKeys: () => boolean;
  lead?: ReactNode;
}): React.JSX.Element {
  const review = pass.skipped > 0 ? focusReviewWords(pass.skipped) : undefined;
  const tally = focusTallyWords(pass);

  const acts: readonly CardStackAct[] = [
    ...(review === undefined ? [] : [{ label: review, icon: <GLYPH.GO_BACK />, onAct: onReview }]),
    {
      label: FOCUS_CAUGHT_UP_WORDS.DONE,
      icon: <GLYPH.DONE />,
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
      flings={{
        [CARD_FLING.BACK]: {
          label: review ?? FOCUS_CAUGHT_UP_WORDS.DONE,
          onFling: review === undefined ? onDone : onReview,
        },
        [CARD_FLING.ON]: { label: FOCUS_CAUGHT_UP_WORDS.DONE, onFling: onDone },
      }}
      holdsKeys={holdsKeys}
      lead={lead}
    >
      <Card>
        <EmptyState icon={<GLYPH.DONE />} title={FOCUS_CAUGHT_UP_WORDS.TITLE} replayUnmasked>
          {tally === "" ? undefined : tally}
        </EmptyState>
      </Card>
    </CardStack>
  );
}
