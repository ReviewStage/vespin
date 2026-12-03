/**
 * use-thread-older.ts -- an Inbox thread's messages older than those the account's items carry of it, held by the host and read a page at a time as the reader scrolls up to the earliest drawn, as the panel's `use-thread-older.ts` reads them.
 *
 * The account's items carry a thread's newest `MAX_MESSAGES_READ` messages,
 * its first, and its open ask. A thread carrying more than its newest run
 * holds its earlier pages in the host (`LIVE_READ.INBOX_THREAD_OLDER`),
 * which keeps them across a launch, so a thread opened again draws them at
 * once. A page is
 * asked through the host (`AGENTS_INBOX_THREAD_OLDER`) below the oldest
 * message drawn, and laid on the held pages as it lands. They are drawn
 * among the thread's messages by its own order (`inboxThreadWithOlder`), so
 * each lands between the first message and those drawn after it and none
 * drawn moves.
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
import { LIVE_READ } from "@repo/features/live-wire";
import { OLDER_READ, olderReads } from "@repo/features/older-reads";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollowsOf } from "../host/live-follow.js";

/** The older messages of a thread as it draws them, and its ask of the next page. */
export interface ThreadOlder {
  /** The messages read older than those the thread carries, oldest first. */
  readonly messages: readonly InboxMessage[];
  /** Asks the next page; none where nothing older stands to read, or no workspace is named. */
  readonly load: (() => void) | undefined;
  /** Asks the page again once its ask failed, as Try again does. */
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

/** A thread's earlier pages as the screen holds them: its workspace and the thread. */
interface OlderKey {
  readonly workspaceId: string;
  readonly itemId: string;
}

const NONE: readonly InboxMessage[] = [];

const NO_KEYS: readonly OlderKey[] = [];

function sameKey(one: OlderKey, other: OlderKey): boolean {
  return one.workspaceId === other.workspaceId && one.itemId === other.itemId;
}

/** The older messages of the thread of `itemId`, `thread` as the account's items carry it, held and read in its workspace, `workspaceId`. */
export function useThreadOlder(
  itemId: string,
  workspaceId: string | undefined,
  thread: readonly InboxMessage[],
): ThreadOlder {
  const acts = useHostActs();

  const on = workspaceId !== undefined;

  const keys = useMemo(
    () => (workspaceId !== undefined ? [{ workspaceId, itemId }] : NO_KEYS),
    [workspaceId, itemId],
  );

  useLiveFollowsOf(keys, sameKey, (key) => acts[ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW](key));

  const pagesSelect = useMemo(
    () => (state: AppStateSnapshot) =>
      workspaceId === undefined
        ? undefined
        : state[LIVE_READ.INBOX_THREAD_OLDER][workspaceId]?.[itemId]?.rows,
    [workspaceId, itemId],
  );

  const pages = useQuery({ ...appStateQuery, select: pagesSelect }).data;
  // Note that the screen's ask of a page is the shared controller's (`@repo/features/older-reads`), which a scroll in the same tick as another reads before either is drawn.
  const [reads] = useState(() => olderReads<string>());
  useSyncExternalStore(reads.subscribe, reads.now);
  const [seen, setSeen] = useState<InboxThreadSeen>({ itemId, thread, slides: undefined });
  // Note that the run sliding on is laid over the pages in the very draw that carries it, so none of them is drawn away for a frame before the host lays it (`inboxThreadSeen`).
  const now = inboxThreadSeen(seen, itemId, thread, pages, reads.reading(itemId));

  if (now !== seen) setSeen(now);
  const { slides } = now;
  const slid = acts[ACT_KIND.AGENTS_INBOX_THREAD_OLDER_SLID];
  const from = pages?.top;

  // Note that the slides are told once the host holds pages below a top they slid from, a first page read as the run slid among them.
  useEffect(() => {
    if (slides === undefined || from === undefined || !slides.froms.includes(from)) return;

    if (workspaceId === undefined) return;
    slid({ workspaceId, itemId, from, top: slides.top, messages: slides.messages }).catch(
      (cause: unknown) => console.error("Keeping the thread's earlier messages did not go.", cause),
    );
  }, [slides, from, itemId, workspaceId, slid]);

  const drawn = inboxThreadOlderDrawn(inboxThreadOlderWithSlides(pages, slides), thread);
  const cursor = drawn.before;
  // Note that the host checks a continuation against the top it holds, never one a slide drawn here still lays over it.
  const continues = drawn.joined ? from : undefined;
  const readOlder = acts[ACT_KIND.AGENTS_INBOX_THREAD_OLDER];

  const ask = useCallback(
    (again: boolean) => {
      if (workspaceId === undefined || cursor === undefined) return;

      // Note that a page that landed is laid on the held pages by the host, which moves the cursor past the ask, so it holds off nothing after.
      reads.ask(itemId, cursor, again, () =>
        readOlder({
          itemId,
          before: cursor,
          workspaceId,
          ...(continues === undefined ? undefined : { continues }),
        }).then((answer) => ("failure" in answer ? OLDER_READ.FAILED : undefined)),
      );
    },
    [reads, itemId, workspaceId, cursor, continues, readOlder],
  );

  const load = useCallback(() => ask(false), [ask]);
  const retry = useCallback(() => ask(true), [ask]);
  const standing = on && cursor !== undefined ? reads.standing(itemId, cursor) : undefined;

  return {
    messages: on ? drawn.messages : NONE,
    load: on && cursor !== undefined ? load : undefined,
    retry,
    loading: standing === OLDER_READ.READING,
    failed: standing === OLDER_READ.FAILED,
  };
}
