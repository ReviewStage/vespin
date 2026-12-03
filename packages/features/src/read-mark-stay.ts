/**
 * read-mark-stay.ts -- the read marks a client sets while a task or a Manager's chat stands open, one sequence for every client.
 *
 * A stay on a task's page or a Manager's chat moves the reader's mark of it
 * (`read-mark.ts`) as the reader sees it: read through as it opens, which
 * takes back a mark of it as unread; seen whenever what it shows moves while
 * it stands open (the task's agents' activity, or what the chat last said),
 * since the reader sees it land; and seen again as it is left. Mark unread
 * from within a Manager's chat holds every look for the rest of the stay, so
 * the mark stands where the reader put it until they open the chat again.
 * The controller holds no React: the panel's and the iOS app's hooks drive it
 * from their effects, and each look goes through the `look` its caller hands
 * in, quietly, since no person pressed for it.
 */

import { READ_MARK, type ReadMark, unreadThroughOf } from "./read-mark.js";

/** Sends one look at the task or chat `id`, moving the reader's mark of it as `readMark` asks. */
export type StayLook = (id: string, readMark: ReadMark) => void;

/** The looks of one page that opens on a task or a chat, and on another in its place. */
export interface ReadMarkStay {
  /** The page opens on `id`: reads it through and lets go of a hold Mark unread left. */
  readonly open: (id: string) => void;
  /** What `id` shows moved to `at`: seen where it moved during the stay; the first reading of a stay only records it, since the opening read covers it. */
  readonly moved: (id: string, at: number | undefined) => void;
  /** Reads `id` through now and leaves a mark by hand standing, as the page leaving it or a dismissal does. */
  readonly seen: (id: string) => void;
  /** The reader marked `id` unread from within the stay: every look is held until it opens again. Answers what to call where the service did not take the mark, which answers whether a hold from earlier in the stay still stands. */
  readonly holdUnread: (id: string) => () => boolean;
}

/** A Manager's chat's mark as its row carries it, and when it last said something. */
export interface ChatMark {
  readonly saidAt?: number | undefined;
  readonly readThrough?: number | undefined;
  readonly markedUnread?: boolean | undefined;
}

/** One stay on a Manager's chat: the agent, where New stands, and whether it may stand over the reader's own message. */
export interface ChatStay {
  readonly agentId: string | undefined;
  /** The instant New stands after; none where nothing stood unread. */
  readonly newAfter: number | undefined;
  /** Whether New may stand over the reader's own message, as it does where they marked the chat unread from it. */
  readonly newOverOwn: boolean;
}

/**
 * The looks of a page, sent through `look`. Note that a stay opening forgets
 * what the last one showed, so its own first reading is recorded rather than
 * read as a move: a caller opens the stay before it reports what it shows.
 */
export function readMarkStay(look: StayLook): ReadMarkStay {
  let held = false;
  let shown: { id: string; at: number | undefined } | undefined;

  const quiet = (id: string, readMark: ReadMark) => {
    if (!held) look(id, readMark);
  };

  return {
    open: (id) => {
      held = false;
      shown = undefined;
      look(id, READ_MARK.READ);
    },
    moved: (id, at) => {
      const was = shown;
      shown = { id, at };

      if (was?.id !== id || was.at === at) return;
      quiet(id, READ_MARK.SEEN);
    },
    seen: (id) => quiet(id, READ_MARK.SEEN),
    holdUnread: (id) => {
      const before = held;
      held = true;

      // Note that a mark the service did not take lets the hold go back to how it stood, and one that held nothing catches up the looks it held by one.
      return () => {
        held = before;

        if (!before) look(id, READ_MARK.SEEN);

        return before;
      };
    },
  };
}

/** A stay as the page opens on the chat: New after the mark it finds, where the reader marked it unread, over their own message too, or where it said something after the mark. */
export function openedChatStay(agentId: string | undefined, mark: ChatMark | undefined): ChatStay {
  const marked = mark?.markedUnread === true;

  const said =
    mark?.saidAt !== undefined && mark.readThrough !== undefined && mark.saidAt > mark.readThrough;

  return { agentId, newAfter: marked || said ? mark?.readThrough : undefined, newOverOwn: marked };
}

/** The stay Mark unread leaves, pressed on a message sent at `sentAt`: New over that message, whoever wrote it. */
export function unreadChatStay(agentId: string, sentAt: number): ChatStay {
  return { agentId, newAfter: unreadThroughOf(sentAt), newOverOwn: true };
}
