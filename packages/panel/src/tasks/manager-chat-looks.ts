import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { READ_MARK } from "@repo/features/read-mark";
import {
  type ChatMark,
  type ChatStay,
  chatMarkUnread,
  openedChatStay,
  readMarkStay,
  unreadChatStay,
} from "@repo/features/read-mark-stay";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE, useKeptShown, useKeptShownNow, whileKeptShown } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createStore, useSelector } from "@tanstack/react-store";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { managerThreadsQuery } from "../live-reads.js";
import { useMutationCalls } from "../mutation-calls.js";
import { showToast } from "../toast.js";
import { useWindowLooked } from "../use-page-visible.js";

const CHAT_MARK_REFUSED = "Couldn't mark the chat. Try again.";

const THREAD_MARK_REFUSED = "Couldn't mark the thread. Try again.";

export function threadMarkRefused(
  answer: ActResult<typeof ACT_KIND.AGENTS_MARK_READ>,
  asked: { readonly agentId: string; readonly thread?: string | undefined },
): void {
  if (asked.thread === undefined || !("failure" in answer)) return;

  showToast({
    words: THREAD_MARK_REFUSED,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.ACT, cause: answer },
  });
}

export interface ManagerChatMark {
  readonly newAfter: number | undefined;
  readonly newOverOwn: boolean;
  readonly unread: boolean;
  readonly markUnread: ((message: ManagerChatLiveMessage) => void) | undefined;
}

const markedUnreadStore = createStore<string | undefined>(undefined);

export function useChatMarkedUnread(agentId: string): boolean {
  return useSelector(markedUnreadStore, (marked) => marked === agentId);
}

function sameStay(one: ChatStay, other: ChatStay): boolean {
  return (
    one.agentId === other.agentId &&
    one.newAfter === other.newAfter &&
    one.newOverOwn === other.newOverOwn
  );
}

function placedStay(agentId: string, mark: ChatMark): (standing: ChatStay) => ChatStay {
  const opened = openedChatStay(agentId, mark);

  return (standing) => (sameStay(standing, opened) ? standing : opened);
}

export function useManagerChatLooks(agentId: string | undefined, mark: ChatMark): ManagerChatMark {
  const { saidAt } = mark;
  const { mutate: markAgentRead } = useMutationCalls(actMutation(ACT_KIND.AGENTS_MARK_READ));

  const { mutate: markAgentUnread } = useMutation(
    pressMutation(ACT_KIND.AGENTS_MARK_READ, { words: () => CHAT_MARK_REFUSED }),
  );

  const [stay, setStay] = useState(() => openedChatStay(agentId, mark));

  if (stay.agentId !== agentId) setStay(openedChatStay(agentId, mark));

  const markUnreadNow = chatMarkUnread(mark);
  const [awaitingUnread, setAwaitingUnread] = useState<string | undefined>(undefined);

  if (awaitingUnread !== undefined && (markUnreadNow || awaitingUnread !== agentId)) {
    setAwaitingUnread(undefined);
  }

  const looks = useMemo(
    () => readMarkStay((agentId, readMark) => markAgentRead({ agentId, readMark })),
    [markAgentRead],
  );

  const page = useKeptShown();
  const looked = useWindowLooked();
  const lookedNow = useRef(looked);
  lookedNow.current = looked;
  const latest = useRef(mark);
  latest.current = mark;
  const visit = useRef(0);
  const unopened = useRef(false);

  useEffect(() => {
    if (agentId === undefined) return;
    let revealed = false;

    return whileKeptShown(page, () => {
      visit.current += 1;

      if (revealed) setStay(placedStay(agentId, latest.current));

      revealed = true;
      unopened.current = !lookedNow.current;

      if (lookedNow.current) {
        looks.open(agentId);
        looks.moved(agentId, latest.current.saidAt);
      }

      return () => {
        visit.current += 1;

        if (lookedNow.current && !unopened.current) looks.seen(agentId);
        markedUnreadStore.setState((marked) => (marked === agentId ? undefined : marked));
      };
    });
  }, [agentId, looks, page]);

  useEffect(() => {
    if (agentId === undefined || !looked || !page.now()) return;
    const opening = unopened.current;
    unopened.current = false;
    setStay(placedStay(agentId, latest.current));

    if (opening) looks.open(agentId);
  }, [agentId, looked, looks, page]);

  useEffect(() => {
    if (agentId === undefined || !looked || !page.now()) return;
    looks.moved(agentId, saidAt);
  }, [agentId, saidAt, looked, looks, page]);

  const markUnread = useCallback(
    (message: ManagerChatLiveMessage) => {
      if (agentId === undefined) return;
      const before = stay;
      const during = visit.current;
      const letGo = looks.holdUnread(agentId);
      markedUnreadStore.setState(() => agentId);
      setStay(unreadChatStay(agentId, message.createdAt));
      setAwaitingUnread(agentId);

      const refused = () => {
        setAwaitingUnread((awaiting) => (awaiting === agentId ? undefined : awaiting));

        if (visit.current !== during) return;
        setStay((standing) => (standing.agentId === agentId ? before : standing));

        if (letGo()) return;
        markedUnreadStore.setState((marked) => (marked === agentId ? undefined : marked));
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
    [agentId, stay, looks, markAgentUnread],
  );

  const current = stay.agentId === agentId;

  return {
    newAfter: current ? stay.newAfter : undefined,
    newOverOwn: current && stay.newOverOwn,
    unread: markUnreadNow || awaitingUnread === agentId,
    markUnread: agentId === undefined ? undefined : markUnread,
  };
}

export function useManagerThreadMarkUnread(
  agentId: string,
  root: string,
): (message: ManagerChatLiveMessage, refused: () => void) => void {
  const { mutate: markThread } = useMutation({
    ...pressMutation(ACT_KIND.AGENTS_MARK_READ),
    onSuccess: threadMarkRefused,
  });

  return useCallback(
    (message: ManagerChatLiveMessage, refused: () => void) =>
      markThread(
        {
          agentId,
          thread: root,
          readMark: READ_MARK.UNREAD,
          unreadFrom: { messageId: message.id, sentAt: message.createdAt },
        },
        {
          onError: refused,
          onSuccess: (answer) => {
            if ("failure" in answer) refused();
          },
        },
      ),
    [agentId, root, markThread],
  );
}

interface ThreadStay {
  readonly agentId: string;
  readonly root: string;
  read: boolean;
  readonly markedAsBegun: number | undefined;
  newestAt: number | undefined;
}

export interface ThreadLooking {
  readonly agentId: string;
  readonly root: string;
  readonly readerId: string | undefined;
  readonly shown: boolean;
  readonly newestAt: number | undefined;
}

export function useManagerThreadLooks({
  agentId,
  root,
  readerId,
  shown: threadShown,
  newestAt,
}: ThreadLooking): void {
  const { mutateAsync: markThread } = useMutationCalls(actMutation(ACT_KIND.AGENTS_MARK_READ));
  const looked = useWindowLooked();
  const page = useKeptShown();
  const pageShown = useKeptShownNow();

  const { data: handMark } = useQuery({
    ...managerThreadsQuery(readerId),
    select: (page) => {
      const thread = page.threads.find((each) => each.agentId === agentId && each.rootId === root);

      return thread?.markedUnread === true
        ? (thread.readThrough ?? Number.NEGATIVE_INFINITY)
        : undefined;
    },
  });

  const handMarked = useRef(handMark);
  handMarked.current = handMark;

  const stay = useRef<ThreadStay>(undefined);

  useEffect(() => {
    if (!threadShown || !pageShown || !page.now()) {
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

    const opening = !current.read;

    if (
      opening &&
      handMarked.current !== undefined &&
      handMarked.current !== current.markedAsBegun
    ) {
      return;
    }

    if (
      !opening &&
      (newestAt === undefined || newestAt === current.newestAt || handMarked.current !== undefined)
    ) {
      return;
    }

    const seen = current.newestAt;
    current.read = true;
    current.newestAt = newestAt;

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
  }, [agentId, root, threadShown, pageShown, page, looked, newestAt, markThread]);
}
