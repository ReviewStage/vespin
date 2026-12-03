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

export interface ThreadOlder {
  readonly messages: readonly InboxMessage[];
  readonly load: (() => void) | undefined;
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

const NONE: readonly InboxMessage[] = [];

export function useThreadOlder(
  itemId: string | undefined,
  workspaceId: string | undefined,
  thread: readonly InboxMessage[],
): ThreadOlder {
  const on = workspaceId !== undefined;
  const held = useHeld(inboxThreadOlderQuery(workspaceId, itemId));
  const pages = "value" in held ? held.value : undefined;
  const [reads] = useState(() => olderReads<string>());
  useSyncExternalStore(reads.subscribe, reads.now);
  const [seen, setSeen] = useState<InboxThreadSeen>({ itemId, thread, slides: undefined });
  const reading = itemId === undefined ? undefined : reads.reading(itemId);
  const now = inboxThreadSeen(seen, itemId, thread, pages, reading);

  if (now !== seen) setSeen(now);
  const { slides } = now;

  const { mutate: slid } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_THREAD_OLDER_SLID));
  const from = pages?.top;

  useEffect(() => {
    if (slides === undefined || from === undefined || !slides.froms.includes(from)) return;

    if (itemId === undefined || workspaceId === undefined) return;
    slid({ workspaceId, itemId, from, top: slides.top, messages: slides.messages });
  }, [slides, from, itemId, workspaceId, slid]);

  const drawn = inboxThreadOlderDrawn(inboxThreadOlderWithSlides(pages, slides), thread);
  const cursor = drawn.before;
  const continues = drawn.joined ? from : undefined;

  const ask = useCallback(
    (again: boolean) => {
      if (itemId === undefined || workspaceId === undefined || cursor === undefined) return;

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
