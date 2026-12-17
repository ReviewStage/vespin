import type { DeckPass } from "@repo/features/inbox-deck-model";
import { INBOX_FEED_EMPTY } from "@repo/features/inbox-list-model";
import { Card, CardStack, type CardStackAct, EMPTY_STATE_ACTION_LOOK, EmptyState } from "@repo/ui";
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

const FOCUS_ZERO_WORDS = {
  TITLE: "Inbox zero",
  BODY: "You went through every card. New asks land here as agents send them.",
  BACK: "Back to the feed",
} as const;

export function FocusZero({
  hadCards,
  toFeed,
}: {
  hadCards: boolean;
  toFeed: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <EmptyState
      icon={<GLYPH.DONE />}
      title={hadCards ? FOCUS_ZERO_WORDS.TITLE : undefined}
      replayUnmasked
      action={
        toFeed === undefined
          ? undefined
          : {
              label: FOCUS_ZERO_WORDS.BACK,
              look: EMPTY_STATE_ACTION_LOOK.QUIET,
              icon: <GLYPH.INBOX />,
              onClick: toFeed,
            }
      }
    >
      {hadCards ? FOCUS_ZERO_WORDS.BODY : INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
    </EmptyState>
  );
}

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
}: {
  pass: Pick<DeckPass, "done" | "skipped">;
  back: (() => void) | undefined;
  onReview: () => void;
  onDone: () => void;
  holdsKeys: () => boolean;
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
      holdsKeys={holdsKeys}
    >
      <Card>
        <EmptyState icon={<GLYPH.DONE />} title={FOCUS_CAUGHT_UP_WORDS.TITLE} replayUnmasked>
          {tally === "" ? undefined : tally}
        </EmptyState>
      </Card>
    </CardStack>
  );
}
