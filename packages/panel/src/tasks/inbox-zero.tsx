import { INBOX_FEED_EMPTY } from "@repo/features/inbox-list-model";
import { EMPTY_STATE_ACTION_LOOK, EmptyState } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { createContext, useContext } from "react";

export const INBOX_ZERO_VIEW = {
  FOCUS: "focus",
  MAIL: "mail",
} as const;

export type InboxZeroView = (typeof INBOX_ZERO_VIEW)[keyof typeof INBOX_ZERO_VIEW];

const INBOX_ZERO_WORDS = {
  TITLE: "Inbox zero",
  BACK: "Back to the feed",
  CLEARED: {
    [INBOX_ZERO_VIEW.FOCUS]: "You went through every card. New asks land here as agents send them.",
    [INBOX_ZERO_VIEW.MAIL]: "Nothing needs you. New asks land here as agents send them.",
  },
} as const;

export const NO_OPEN_ASKS = "No open asks";

export const BareInboxZeroContext = createContext(false);

export function NoOpenAsks(): React.JSX.Element {
  return <EmptyState icon={<GLYPH.INBOX />} title={NO_OPEN_ASKS} />;
}

const HELD_CARDS = new Set<string>();

export function cardsHeld(
  count: number,
  workspaceId: string | undefined,
  readerId: string | undefined,
): boolean {
  const key = JSON.stringify([workspaceId, readerId]);

  if (count > 0) HELD_CARDS.add(key);

  return HELD_CARDS.has(key);
}

export function InboxZero({
  view,
  hadCards,
  toFeed,
}: {
  view: InboxZeroView;
  hadCards: boolean;
  toFeed: (() => void) | undefined;
}): React.JSX.Element {
  const bare = useContext(BareInboxZeroContext);

  if (bare) return <NoOpenAsks />;

  return (
    <EmptyState
      icon={<GLYPH.DONE />}
      title={hadCards ? INBOX_ZERO_WORDS.TITLE : undefined}
      action={
        toFeed === undefined
          ? undefined
          : {
              label: INBOX_ZERO_WORDS.BACK,
              look: EMPTY_STATE_ACTION_LOOK.QUIET,
              icon: <GLYPH.INBOX />,
              onClick: toFeed,
            }
      }
    >
      {hadCards ? INBOX_ZERO_WORDS.CLEARED[view] : INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
    </EmptyState>
  );
}
