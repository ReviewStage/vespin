/**
 * manager-chat-looks.ts -- the reader's looks at a Manager's chat and at each of its threads, which move their own read marks of them while they stand open, and their Mark unread from one of the chat's messages.
 *
 * A Manager's row in the sidebar stands unread while its chat said
 * something after the reader's mark (`agent-list-row.tsx`). The page moves
 * the mark as a task's page moves a task's (`use-task-looks.ts`): read
 * through as it opens, seen as it closes, and seen again whenever the chat
 * says something while it stands open, since the reader sees it land. Each
 * look goes quietly, since no person pressed for it.
 *
 * Mark unread, as Slack's, from any message of the chat, moves the mark
 * back to just before it and marks the chat unread by hand, so it reads
 * unread whoever wrote what follows, until the reader opens it again. The
 * page then moves the mark no more for the rest of the stay, so New stands
 * over that message when the reader comes back, and its sidebar row reads
 * unread at once, though its page stands open (`useChatMarkedUnread`). The
 * page draws New over the first message after the mark it found as it
 * opened, where the chat then read unread, skipping the reader's own unless
 * they marked it unread, or over the message Mark unread was pressed on.
 *
 * A thread opened in a tab of its own moves the reader's mark of that thread
 * alone (`useManagerThreadLooks`): read as it is looked at, and seen as a
 * reply lands in it while it is, so the Inbox reads a thread read once the
 * reader has read it in the Manager's chat.
 */

import type { AgentSummary } from "@repo/features/agent-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createStore, useSelector } from "@tanstack/react-store";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { managerThreadsQuery } from "../live-reads.js";
import { useWindowLooked } from "../use-page-visible.js";

/** What the page reads of the reader's mark: where New stands, and Mark unread from a message. */
export interface ManagerChatMark {
  /** The instant New stands after: the mark the page found as it opened where the chat then read unread, or the one Mark unread left; none where nothing stood unread. */
  readonly newAfter: number | undefined;
  /** Whether New may stand over the reader's own message, as it does where they marked the chat unread from it; else it skips their own. */
  readonly newOverOwn: boolean;
  /** Moves the reader's mark back to just before the message, and holds it there for the rest of the stay; none for an agent that is no Manager. */
  readonly markUnread: ((message: ManagerChatLiveMessage) => void) | undefined;
}

/** The reader's mark of the chat as its row carries it, and when the Manager last said something. */
type ChatMarkRead = Pick<AgentSummary, "saidAt" | "readThrough" | "markedUnread">;

/** One stay on a Manager's page: the agent, where New stands, and whether it may stand over the reader's own message. */
interface ChatStay {
  readonly agentId: string | undefined;
  readonly newAfter: number | undefined;
  readonly newOverOwn: boolean;
}

/** The Manager whose chat the reader marked unread while its page stands open, none otherwise. */
const markedUnreadStore = createStore<string | undefined>(undefined);

/** Whether the reader marked the Manager's chat unread while its page stands open, so its row reads unread though it is the page on screen. */
export function useChatMarkedUnread(agentId: string): boolean {
  return useSelector(markedUnreadStore, (marked) => marked === agentId);
}

/** A stay as the page opens on the agent: New after the mark it finds, where the reader marked the chat unread, over their own message too, or where it said something after the mark. */
function openedStay(agentId: string | undefined, mark: ChatMarkRead): ChatStay {
  const { saidAt, readThrough, markedUnread } = mark;
  const said = saidAt !== undefined && readThrough !== undefined && saidAt > readThrough;
  const unread = markedUnread === true || said;

  return { agentId, newAfter: unread ? readThrough : undefined, newOverOwn: markedUnread === true };
}

/** Moves the reader's mark of the Manager's chat while its page stands open, and offers Mark unread; nothing for an agent that is no Manager (`agentId` none). */
export function useManagerChatLooks(
  agentId: string | undefined,
  mark: ChatMarkRead,
): ManagerChatMark {
  const { saidAt } = mark;
  const { mutate: markAgentRead } = useMutation(actMutation(ACT_KIND.AGENTS_MARK_READ));
  const { mutate: markAgentUnread } = useMutation(pressMutation(ACT_KIND.AGENTS_MARK_READ));
  const [stay, setStay] = useState(() => openedStay(agentId, mark));

  // Note that a page opening on another agent is a stay of its own, found before its first look moves the mark.
  if (stay.agentId !== agentId) setStay(openedStay(agentId, mark));

  // Note that the closing look reads whether the reader marked the chat unread as it runs, after the stay's last render.
  const markedUnread = useRef(false);

  const look = useCallback(
    (agentId: string, readMark: ReadMark) => {
      if (!markedUnread.current) markAgentRead({ agentId, readMark });
    },
    [markAgentRead],
  );

  useEffect(() => {
    if (agentId === undefined) return;
    markedUnread.current = false;
    look(agentId, READ_MARK.READ);

    return () => {
      look(agentId, READ_MARK.SEEN);
      markedUnreadStore.setState((marked) => (marked === agentId ? undefined : marked));
    };
  }, [agentId, look]);

  // Note that what the chat said as the page opened is read by the look opening it, so only a message during the stay is a look of its own.
  const seen = useRef<{ agentId: string; saidAt: number | undefined } | undefined>(undefined);

  useEffect(() => {
    const was = seen.current;
    seen.current = agentId === undefined ? undefined : { agentId, saidAt };

    if (agentId === undefined || was?.agentId !== agentId || was.saidAt === saidAt) return;
    look(agentId, READ_MARK.SEEN);
  }, [agentId, saidAt, look]);

  const markUnread = useCallback(
    (message: ManagerChatLiveMessage) => {
      if (agentId === undefined) return;
      const before = stay;
      const held = markedUnread.current;
      markedUnread.current = true;
      markedUnreadStore.setState(() => agentId);
      setStay({ agentId, newAfter: unreadThroughOf(message.createdAt), newOverOwn: true });

      // Note that a mark the service did not take is let go, as the host lets its drawn mark go, back to the stay as it stood: one marked unread earlier in it stays held, and one that held nothing catches the looks it held up by one.
      const refused = () => {
        markedUnread.current = held;
        setStay((standing) => (standing.agentId === agentId ? before : standing));

        if (held) return;
        markedUnreadStore.setState((marked) => (marked === agentId ? undefined : marked));
        markAgentRead({ agentId, readMark: READ_MARK.SEEN });
      };

      markAgentUnread(
        {
          agentId,
          readMark: READ_MARK.UNREAD,
          unreadFrom: { messageId: message.id, sentAt: message.createdAt },
        },
        {
          onError: refused,
          onSuccess: (answer) => {
            if ("failure" in answer) refused();
          },
        },
      );
    },
    [agentId, stay, markAgentRead, markAgentUnread],
  );

  const current = stay.agentId === agentId;

  return {
    newAfter: current ? stay.newAfter : undefined,
    newOverOwn: current && stay.newOverOwn,
    markUnread: agentId === undefined ? undefined : markUnread,
  };
}

/** One stay on a thread, as its looks weigh it (`useManagerThreadLooks`). */
interface ThreadStay {
  readonly agentId: string;
  readonly root: string;
  /** Whether the stay's opening read was asked and not refused. */
  read: boolean;
  /** Where the reader's mark set by hand stood as the stay began, which its opening read takes back; none where they had set none. */
  readonly markedAsBegun: number | undefined;
  /** The newest message the stay's last look saw. */
  newestAt: number | undefined;
}

/** What a thread's looks are moved by: the thread, the reader whose threads read marks it, whether its tab stands shown with the thread drawn, and when its newest message was written. */
export interface ThreadLooking {
  readonly agentId: string;
  readonly root: string;
  readonly readerId: string | undefined;
  /** Whether the thread's tab stands shown with the thread's own messages drawn, not a skeleton while they are read. */
  readonly shown: boolean;
  readonly newestAt: number | undefined;
}

/**
 * Moves the reader's own mark of one thread of a Manager's chat, the one
 * rooted at `root`, while its tab stands shown with the thread drawn and the
 * reader can be looking at the window (`useWindowLooked`): read through as
 * the thread is first looked at in a stay, which takes back a mark of it as
 * unread; seen each time a message of it lands while it stays looked at
 * (`newestAt` moving), and as the reader looks back at the window where one
 * landed meanwhile, so what it showed them, and nothing after, is read. A mark the reader set by hand
 * (Mark as unread, from its card beside it) stands for the rest of the stay:
 * nothing but a new stay reads it. Note that it sends nothing as it stops
 * being shown or closes, unlike the whole chat's (`useManagerChatLooks`),
 * because a look reads through the service's own clock, past a reply on its
 * way that the reader never saw. Each look goes quietly, since no person
 * pressed for it. Note too that a thread's own mark, once it holds one, is
 * what the Inbox reads it by over the whole chat's (`thread_read`), so only a
 * look at the thread itself reads it, as Slack's thread reads its replies.
 */
export function useManagerThreadLooks({
  agentId,
  root,
  readerId,
  shown,
  newestAt,
}: ThreadLooking): void {
  const { mutateAsync: markThread } = useMutation(actMutation(ACT_KIND.AGENTS_MARK_READ));
  const looked = useWindowLooked();

  // Note that a mark the reader set by hand is told apart from another by where it stands, since each Mark as unread moves it to just before its message.
  const { data: handMark } = useQuery({
    ...managerThreadsQuery(readerId),
    select: (page) => {
      const thread = page.threads.find((each) => each.agentId === agentId && each.rootId === root);

      return thread?.markedUnread === true
        ? (thread.readThrough ?? Number.NEGATIVE_INFINITY)
        : undefined;
    },
  });

  // Note that the reader's mark set by hand is read as each look goes, so their mark set mid-stay holds without a look of its own.
  const handMarked = useRef(handMark);
  handMarked.current = handMark;

  // The thread the reader's stay is on: whether its opening read was taken, whether they had marked it unread by hand as the stay began, and the newest message its last look saw, past which alone a later look moves the mark.
  const stay = useRef<ThreadStay>(undefined);

  useEffect(() => {
    if (!shown) {
      stay.current = undefined;

      return;
    }

    if (!looked) return;
    const held = stay.current;

    const current =
      held !== undefined && held.agentId === agentId && held.root === root
        ? held
        : { agentId, root, read: false, markedAsBegun: handMarked.current, newestAt: undefined };

    stay.current = current;

    // Note that the opening read takes back the mark the reader set by hand before the stay, but never one they set during it, though the service did not take that read the first time.
    const opening = !current.read;

    if (
      opening &&
      handMarked.current !== undefined &&
      handMarked.current !== current.markedAsBegun
    ) {
      return;
    }

    // Note that a look reads through the service's own clock, so one goes only once the thread drew a message past the last look, never on the reader looking back alone, which would read past a reply still on its way.
    if (
      !opening &&
      (newestAt === undefined || newestAt === current.newestAt || handMarked.current !== undefined)
    ) {
      return;
    }

    const seen = current.newestAt;
    current.read = true;
    current.newestAt = newestAt;

    // Note that a look the service did not take leaves what it read to be looked at again as the reader next looks back: the stay's opening read, or the messages it saw.
    const missed = () => {
      if (stay.current !== current) return;

      if (opening) current.read = false;
      else if (current.newestAt === newestAt) current.newestAt = seen;
    };

    void markThread({
      agentId,
      readMark: opening ? READ_MARK.READ : READ_MARK.SEEN,
      thread: root,
    }).then((answer) => ("failure" in answer ? missed() : undefined), missed);
  }, [agentId, root, shown, looked, newestAt, markThread]);
}
