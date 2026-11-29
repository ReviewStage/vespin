/**
 * feed-card.tsx -- the card one entry of a feed stands in: a quiet head naming where it stands, its acts at the head's end, and what it holds under it.
 *
 * An Inbox feed lists entries from many places, a Manager's chat and many
 * tasks, so each card's head names its place, as a channel's line heads a
 * thread in Slack's Threads: the place's name alone, small and in the muted
 * ink, a press that opens it, with no face, glyph, or dot. While something
 * of the entry is new to the reader (`unread`) the name stands in the
 * emphasis weight and the foreground ink. The entry's acts (Remind me, Mark
 * as read) stand at the head's end, handed in as nodes (`actions`). Under
 * the head stands what the entry holds (`children`), its first message
 * carrying its own sender, so a sender is named once, on its message. A
 * fold or a rule under that message stands at the message's text column
 * (`ps-channel-text`), the card's inset lined up with a `ChannelMessage`'s.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import type { ReactNode } from "react";
import { CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";

/** The head's name, in the muted ink at rest and the emphasis weight in the foreground ink while the entry holds something new. */
function placeClass(unread: boolean): string {
  const ink = unread ? "font-emphasis text-foreground" : "text-muted-foreground";

  return `ui-feed-card-place flex min-w-0 flex-1 items-baseline text-caption ${ink}`;
}

/**
 * One entry of a feed in its card: `place` (the Manager's or the task's
 * name), which `onOpenPlace` opens, over `children`, the entry's messages;
 * `actions` at the head's end.
 */
export function FeedCard({
  place,
  onOpenPlace,
  unread = false,
  actions,
  children,
}: {
  /** Where the entry stands: the Manager's name, or the task's. */
  place: string;
  /** Opens where the entry stands: the Manager's chat, or the task. */
  onOpenPlace: () => void;
  /** Whether something of the entry is new to the reader, which sets its place's name in the emphasis weight. */
  unread?: boolean | undefined;
  /** The entry's acts at the head's end, such as Remind me and Mark as read; none where it offers none. */
  actions?: ReactNode;
  /** What the entry holds, its first message naming its own sender. */
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card as={CARD_ELEMENT.ARTICLE} look={CARD_LOOK.SURFACE} padding={CARD_PADDING.FLUSH}>
      <div className="ui-feed-card isolate">
        <div className="ui-feed-card-head relative z-2 flex min-w-0 items-center gap-icon-gap px-card-head-inline pt-card-head-block">
          <span className={placeClass(unread)}>
            <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={onOpenPlace}>
              {place}
            </TextButton>
          </span>
          {actions === undefined || actions === null ? null : (
            <span className="ui-feed-card-actions flex flex-none items-center gap-ui-2">
              {actions}
            </span>
          )}
        </div>
        <div className="ui-feed-card-body flex min-w-0 flex-col gap-tight-gap px-card-head-inline pt-ui-2 pb-card-head-block">
          {children}
        </div>
      </div>
    </Card>
  );
}
