import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { selectAccountId } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { poolRowsQuery, useAppState, useRead, useTransportLiveRead } from "@repo/host/react";
import { pinnedThreadsOf } from "@repo/host/thread-view";

import { useMemo } from "react";
import { useAgentRow } from "../tasks/task-windows.js";

type MessageRows = readonly PoolKindRows[typeof POOL_KIND.MESSAGE][];

type ThreadRows = readonly PoolKindRows[typeof POOL_KIND.MANAGER_THREAD][];

export interface ManagerPinsHeld {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => Promise<void>;
}

export function useManagerPins(managerId: string | undefined): ManagerPinsHeld {
  const accountId = useAppState(selectAccountId);
  const readerId = managerId === undefined ? undefined : accountId;

  const { held, retry } = useTransportLiveRead(
    poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.PINNED, managerId),
  );

  const heldThreads = useRead(poolRowsQuery(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId));

  // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice, which each query names.
  const messages = heldValue(held) as MessageRows | undefined;

  // SAFETY: as above, for the reader's own threads.
  const listed = heldValue(heldThreads) as ThreadRows | undefined;

  const manager = useAgentRow(managerId);
  const title = manager?.title ?? null;
  const face = manager?.face ?? null;

  const threads = useMemo(
    () =>
      messages === undefined
        ? undefined
        : pinnedThreadsOf({ messages, listed: listed ?? [], manager: { title, face } }),
    [messages, listed, title, face],
  );

  return { threads, standing: held.standing, retry };
}
