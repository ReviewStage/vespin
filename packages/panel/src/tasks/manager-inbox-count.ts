/**
 * manager-inbox-count.ts -- a Manager's page's Inbox tab as the feed reads it: the one group its items stand in, and how many of the tab's cards need the reader, which the tab is counted by.
 */

import { inboxRowOf } from "@repo/features/inbox-digest";
import { feedNeedsYouCount, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useFeedThreads } from "./use-feed-threads.js";
import type { HeldTaskInboxControl } from "./use-task-inbox.js";

/** No agent, which the count reads none of, since an agent's failure never needs the reader and the tab lists none. */
const NO_AGENTS: readonly never[] = [];

/** The Manager's items, open and settled, as the one group the feed reads them in, held by the Manager. */
export function useManagerFeedGroups(
  holder: InboxAnyHolder,
  open: readonly InboxItem[],
  settled: readonly InboxItem[],
): readonly InboxGroup<InboxAnyHolder>[] {
  return useMemo(
    () => [{ holder, items: [...open, ...settled].map(inboxRowOf) }],
    [holder, open, settled],
  );
}

/**
 * How many of a Manager's Inbox tab's cards need the reader
 * (`feedNeedsYouCount`), read from the items and chat threads the tab draws
 * and narrowed to the Manager as the tab narrows them: the sidebar's Inbox
 * count (`useInboxViewCount`) kept to one Manager, so the tab counts exactly
 * the cards its Needs you lists. Note that a teammate's ask standing on no
 * thread the reader is in is no card of theirs, so it counts none. Read only
 * where `on`, since the feed alone draws the tab this way.
 */
export function useManagerNeedsYouCount({
  on,
  readerId,
  inbox,
  holder,
  managerId,
  workspaceId,
}: {
  on: boolean;
  readerId: string | undefined;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
  /** The Manager's workspace, which the count's threads are gated on as its feed's are. */
  workspaceId: string;
}): number {
  const now = useMinute();
  // Note that the threads are read every workspace's, as the tab reads them, since narrowing to the Manager keeps its own alone.
  const { threads } = useFeedThreads(on ? readerId : undefined, undefined, workspaceId);
  const groups = useManagerFeedGroups(holder, inbox.board.open, inbox.board.settled);

  return useMemo(
    () =>
      on
        ? feedNeedsYouCount(
            inboxFeedEntries({ groups, threads, agents: NO_AGENTS, readerId, now, managerId }),
          )
        : 0,
    [on, groups, threads, readerId, now, managerId],
  );
}
