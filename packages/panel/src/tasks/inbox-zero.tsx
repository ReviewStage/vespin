import { INBOX_FEED_EMPTY } from "@repo/features/inbox-list-model";
import { EMPTY_STATE_ACTION_LOOK, EmptyState } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";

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

const HELD_CARDS = new Map<string | undefined, Set<string | undefined>>();

function heldBefore(workspaceId: string | undefined, readerId: string | undefined): boolean {
  return HELD_CARDS.get(workspaceId)?.has(readerId) === true;
}

function keepHeld(workspaceId: string | undefined, readerId: string | undefined): void {
  const readers = HELD_CARDS.get(workspaceId) ?? new Set<string | undefined>();
  readers.add(readerId);
  HELD_CARDS.set(workspaceId, readers);
}

export function cardsHeld(
  count: number,
  workspaceId: string | undefined,
  readerId: string | undefined,
): boolean {
  if (count > 0) keepHeld(workspaceId, readerId);

  return heldBefore(workspaceId, readerId);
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
  return (
    <EmptyState
      icon={<GLYPH.DONE />}
      title={hadCards ? INBOX_ZERO_WORDS.TITLE : undefined}
      replayUnmasked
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
