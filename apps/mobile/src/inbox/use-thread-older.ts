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

export interface ThreadOlder {
  readonly messages: readonly InboxMessage[];
  readonly load: (() => void) | undefined;
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

interface OlderKey {
  readonly workspaceId: string;
  readonly itemId: string;
}

const NONE: readonly InboxMessage[] = [];

const NO_KEYS: readonly OlderKey[] = [];

function sameKey(one: OlderKey, other: OlderKey): boolean {
  return one.workspaceId === other.workspaceId && one.itemId === other.itemId;
}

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
  const [reads] = useState(() => olderReads<string>());
  useSyncExternalStore(reads.subscribe, reads.now);
  const [seen, setSeen] = useState<InboxThreadSeen>({ itemId, thread, slides: undefined });
  const now = inboxThreadSeen(seen, itemId, thread, pages, reads.reading(itemId));

  if (now !== seen) setSeen(now);
  const { slides } = now;
  const slid = acts[ACT_KIND.AGENTS_INBOX_THREAD_OLDER_SLID];
  const from = pages?.top;

  useEffect(() => {
    if (slides === undefined || from === undefined || !slides.froms.includes(from)) return;

    if (workspaceId === undefined) return;
    slid({ workspaceId, itemId, from, top: slides.top, messages: slides.messages }).catch(
      (cause: unknown) => console.error("Keeping the thread's earlier messages did not go.", cause),
    );
  }, [slides, from, itemId, workspaceId, slid]);

  const drawn = inboxThreadOlderDrawn(inboxThreadOlderWithSlides(pages, slides), thread);
  const cursor = drawn.before;
  const continues = drawn.joined ? from : undefined;
  const readOlder = acts[ACT_KIND.AGENTS_INBOX_THREAD_OLDER];

  const ask = useCallback(
    (again: boolean) => {
      if (workspaceId === undefined || cursor === undefined) return;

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
