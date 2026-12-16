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

export interface ManagerInboxStanding {
  readonly needsYou: number;
  readonly holds: boolean;
  readonly read: boolean;
}

export function useManagerInboxStanding({
  on,
  readerId,
  inbox,
  holder,
  managerId,
}: {
  on: boolean;
  readerId: string | undefined;
  inbox: Pick<HeldTaskInboxControl, "board" | "drawn" | "failed">;
  holder: InboxAnyHolder;
  managerId: string;
}): ManagerInboxStanding {
  const now = useMinute();
  const { threads, pending } = useFeedThreads(on ? readerId : undefined, undefined);
  const groups = useManagerFeedGroups(holder, inbox.board.open, inbox.board.settled);
  const read = inbox.drawn && !inbox.failed && !pending;

  return useMemo(() => {
    if (!on) return { needsYou: 0, holds: false, read };

    const entries = inboxFeedEntries({
      groups,
      threads,
      agents: NO_AGENTS,
      readerId,
      now,
      managerId,
    });

    return { needsYou: feedNeedsYouCount(entries), holds: entries.length > 0, read };
  }, [on, groups, threads, readerId, now, managerId, read]);
}
