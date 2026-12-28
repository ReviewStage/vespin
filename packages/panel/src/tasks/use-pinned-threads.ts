import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { selectAccountId } from "@repo/host/app-state-reads";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { pinnedThreadsOf } from "@repo/host/thread-view";
import { useMemo } from "react";
import { usePoolRows, usePoolRowsRead } from "../pool-rows.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAppStateSlice } from "../use-app-state.js";

export interface PinnedThreads {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

const NOT_LISTED: readonly PoolKindRows[typeof POOL_KIND.MANAGER_THREAD][] = [];

export function usePinnedThreads(managerId: string): PinnedThreads {
  const { window, retry } = usePoolRowsRead(POOL_KIND.MESSAGE, POOL_INDEX.PINNED, managerId);
  const messages = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const readerId = useAppStateSlice(selectAccountId);

  const listing = usePoolRows(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId);

  const listed = listing.status === WINDOW_READ.ROWS ? listing.rows : NOT_LISTED;
  const manager = useTaskListRow(useTaskListCollections().agents, managerId);
  const title = manager?.title ?? null;
  const face = manager?.face ?? null;

  const threads = useMemo(
    () =>
      messages === undefined
        ? undefined
        : pinnedThreadsOf({ messages, listed, manager: { title, face } }),
    [messages, listed, title, face],
  );

  return {
    threads,
    failed: window.status === WINDOW_READ.FAILED,
    retry,
    heldSome: messages !== undefined,
    heldNewest: messages !== undefined,
  };
}
