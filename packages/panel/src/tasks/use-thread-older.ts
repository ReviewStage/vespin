/**
 * use-thread-older.ts -- an Inbox thread's messages older than those the account's items carry of it, held by the host and read a page at a time as the reader nears the earliest drawn.
 *
 * The account's items carry a thread's newest `MAX_MESSAGES_READ` messages,
 * its first, and its open ask. A thread carrying more than its newest run,
 * in a workspace the window knows, holds its earlier pages in the host (`inboxThreadOlderQuery`, `@repo/host`'s
 * `inbox-thread-older.ts`), which keeps them across a launch, so a thread
 * opened again draws them at once. A page is asked through the host
 * (`AGENTS_INBOX_THREAD_OLDER`) below the oldest message drawn, and laid on
 * the held pages as it lands. They are drawn among the thread's messages
 * by its own order (`inboxThreadWithOlder`), so each lands between the
 * first message and those drawn after it and none drawn moves.
 *
 * They are drawn only while they join beneath the carried run
 * (`inboxThreadOlderDrawn`). As a reply lands and the run slides on, the
 * messages it let go are laid among them at once, and the host is told
 * (`AGENTS_INBOX_THREAD_OLDER_SLID`), so none goes unread between the pages
 * and the run. Where the run jumps past every message it carried, as after
 * a stretch offline, or a message carried outside it, as an open ask pinned
 * there, leaves it, the pages are no longer drawn and are read again from
 * the run's new start, so none is missed or drawn stale.
 */

import {
  type InboxMessage,
  type InboxThreadSeen,
  inboxThreadOlderDrawn,
  inboxThreadOlderWithSlides,
  inboxThreadSeen,
} from "@repo/features/inbox-wire";
import { OLDER_READ, olderReads } from "@repo/features/older-reads";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { inboxThreadOlderQuery, useHeld } from "../live-reads.js";

/** The older messages of a thread as it draws them, and its ask of the next page. */
export interface ThreadOlder {
  /** The messages read older than those the thread carries, oldest first. */
  readonly messages: readonly InboxMessage[];
  /** Asks the next page; none where nothing older stands to read, or no workspace is known. */
  readonly load: (() => void) | undefined;
  /** Asks the page again once its ask failed, as Try again does. */
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

const NONE: readonly InboxMessage[] = [];

/** The older messages of the thread of `itemId`, `thread` as the account's items carry it, held and read in its workspace, `workspaceId`, where one is known. */
export function useThreadOlder(
  itemId: string | undefined,
  workspaceId: string | undefined,
  thread: readonly InboxMessage[],
): ThreadOlder {
  const on = workspaceId !== undefined;
  const held = useHeld(inboxThreadOlderQuery(workspaceId, itemId));
  const pages = "value" in held ? held.value : undefined;
  // Note that the window's ask of a page is the shared controller's (`@repo/features/older-reads`), which a press in the same tick as another reads before either is drawn.
  const [reads] = useState(() => olderReads<string>());
  useSyncExternalStore(reads.subscribe, reads.now);
  const [seen, setSeen] = useState<InboxThreadSeen>({ itemId, thread, slides: undefined });
  const reading = itemId === undefined ? undefined : reads.reading(itemId);
  // Note that the run sliding on is laid over the pages in the very draw that carries it, so none of them is drawn away for a frame before the host lays it (`inboxThreadSeen`).
  const now = inboxThreadSeen(seen, itemId, thread, pages, reading);

  if (now !== seen) setSeen(now);
  const { slides } = now;

  // Note that the slide is drawn from `slides` while the host lays it, so nothing reads the mutation's own standing.
  const { mutate: slid } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_THREAD_OLDER_SLID));
  const from = pages?.top;

  // Note that the slides are told once the host holds pages below a top they slid from, a first page read as the run slid among them.
  useEffect(() => {
    if (slides === undefined || from === undefined || !slides.froms.includes(from)) return;

    if (itemId === undefined || workspaceId === undefined) return;
    slid({ workspaceId, itemId, from, top: slides.top, messages: slides.messages });
  }, [slides, from, itemId, workspaceId, slid]);

  const drawn = inboxThreadOlderDrawn(inboxThreadOlderWithSlides(pages, slides), thread);
  const cursor = drawn.before;
  // Note that the host checks a continuation against the top it holds, never one a slide drawn here still lays over it.
  const continues = drawn.joined ? from : undefined;

  const ask = useCallback(
    (again: boolean) => {
      if (itemId === undefined || workspaceId === undefined || cursor === undefined) return;

      // Note that a page that landed is laid on the held pages by the host, which moves the cursor past the ask, so it holds off nothing after.
      reads.ask(itemId, cursor, again, () =>
        askAct(ACT_KIND.AGENTS_INBOX_THREAD_OLDER, {
          itemId,
          before: cursor,
          workspaceId,
          ...(continues === undefined ? undefined : { continues }),
        }).then((answer) => ("failure" in answer ? OLDER_READ.FAILED : undefined)),
      );
    },
    [reads, itemId, workspaceId, cursor, continues],
  );

  const load = useCallback(() => ask(false), [ask]);
  const retry = useCallback(() => ask(true), [ask]);

  const standing =
    on && itemId !== undefined && cursor !== undefined ? reads.standing(itemId, cursor) : undefined;

  return {
    messages: on ? drawn.messages : NONE,
    load: on && cursor !== undefined ? load : undefined,
    retry,
    loading: standing === OLDER_READ.READING,
    failed: standing === OLDER_READ.FAILED,
  };
}
