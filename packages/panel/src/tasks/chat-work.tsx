/**
 * chat-work.tsx -- the work of a Manager's turn a press away from its chat: Show work in the menu of the turn's first message.
 *
 * A Manager's chat draws its messages alone (`@repo/features/manager-chat-view`),
 * and keeps the work each turn did, its thoughts, calls, and own words, out
 * of sight until the reader asks. A turn that has ended offers Show work
 * in the menu of its first message, which its ⋯ and a right-click open
 * (`manager-chat-tab.tsx`, `chat-message-actions.tsx`), which draws the work
 * under it as the transcript draws a turn's, and Hide work folds it away
 * again, so a finished chat draws no more than its messages. The turn under
 * way's work is the working line's fold instead (`chat-working-line.tsx`).
 */

/** Whether a message's work stands open under it, the press that opens or folds it, and what opens it however often it is asked, as a find landing in it does. */
export interface ChatWorkToggle {
  readonly shown: boolean;
  readonly onToggle: () => void;
  readonly onShow: () => void;
}
