import { inboxRowOf } from "@repo/features/inbox-digest";
import { feedNeedsYouCount, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useFeedThreads } from "./use-feed-threads.js";
import type { HeldTaskInboxControl } from "./use-task-inbox.js";

const NO_AGENTS: readonly never[] = [];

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

export function useManagerNeedsYouCount({
  on,
  readerId,
  inbox,
  holder,
  managerId,
}: {
  on: boolean;
  readerId: string | undefined;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
}): number {
  const now = useMinute();
  const { threads } = useFeedThreads(on ? readerId : undefined, undefined);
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
