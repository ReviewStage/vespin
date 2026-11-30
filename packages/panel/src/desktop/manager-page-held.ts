/**
 * manager-page-held.ts -- what a Manager's page holds across its visits, which the shell keeps while the page itself is drawn only as its route stands.
 *
 * The page is its route's (`desktop-agent-page.tsx`), so leaving it, by
 * Back, the sidebar, or any other door, lets it go; what the reader had
 * open there is kept here instead, one set per Manager in each window, so
 * the page drawn again finds it as it stood, as a workspace's Tasks page
 * finds its own (`tasks-page-held.ts`): the tab shown, the thread the Inbox
 * tab showed beside its list, the thread open beside the chat, and the
 * width that thread's pane was dragged to, and where the chat and each
 * thread beside it were left scrolled, as a chat app keeps a channel's
 * place (`@repo/ui/conversation`'s `ConversationPlace`). A thread since
 * deleted is the page's to let go of as it finds it gone.
 */

import { ConversationPlace } from "@repo/ui/conversation";
import { Store } from "@tanstack/react-store";

/** The views a Manager's page offers on its tab row. */
export const MANAGER_VIEW = {
  OVERVIEW: "overview",
  MESSAGES: "messages",
  INBOX: "inbox",
} as const;

export type ManagerView = (typeof MANAGER_VIEW)[keyof typeof MANAGER_VIEW];

/** The width a thread's pane beside a Manager's chat opens at, in CSS pixels, before it is dragged. */
export const THREAD_PANE_OPENS_AT = 420;

/** What one Manager's page holds across its visits. */
export class ManagerPageHeld {
  /** The tab shown; the chat until another is chosen. */
  readonly view = new Store<ManagerView>(MANAGER_VIEW.MESSAGES);
  /** The thread the Inbox tab shows beside its list, by its item's id; none while the list stands alone. */
  readonly inboxThread = new Store<string | undefined>(undefined);
  /** The thread open beside the chat, by the message it stands on; none while the chat stands alone. */
  readonly besideThread = new Store<string | undefined>(undefined);
  /** The width the thread's pane beside the chat was last dragged to. */
  readonly threadWidth = new Store<number>(THREAD_PANE_OPENS_AT);
  /** Where the chat was left scrolled. */
  readonly chat = new ConversationPlace();
  readonly #threads = new Map<string, ConversationPlace>();

  /** Where the thread on the message `root` was left scrolled beside the chat, kept from its first opening. */
  threadPlace(root: string): ConversationPlace {
    const place = this.#threads.get(root) ?? new ConversationPlace();
    this.#threads.set(root, place);

    return place;
  }
}

/** Each Manager's page holdings in one window, by the Manager's id, made at its first visit. */
export class ManagerPagesHeld {
  readonly #held = new Map<string, ManagerPageHeld>();

  /** The holdings of the page of the Manager `agentId`. */
  of(agentId: string): ManagerPageHeld {
    const held = this.#held.get(agentId) ?? new ManagerPageHeld();
    this.#held.set(agentId, held);

    return held;
  }
}
