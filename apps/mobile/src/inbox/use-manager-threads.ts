import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { selectAccountId } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import type { POOL_KIND, PoolKindRows } from "@repo/host/pool-rows";
import { readerThreadsQuery, useAppState, useHostActs, useLiveRead } from "@repo/host/react";
import { threadViewOf } from "@repo/host/thread-view";

import { useMemo } from "react";
import { type ManagerThreadsPaged, useManagerThreadsPagedOver } from "./manager-threads-paged.js";

type ThreadRows = readonly PoolKindRows[typeof POOL_KIND.MANAGER_THREAD][];

export interface ManagerThreadsHeld {
  readonly page: ManagerThreadsPageView | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => void;
}

export function useManagerThreads(on = true): ManagerThreadsHeld {
  const accountId = useAppState(selectAccountId);

  const { held, retry } = useLiveRead(
    readerThreadsQuery(accountId, on ? undefined : { rests: true }),
  );

  const page = useMemo(() => {
    // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice, which the query names.
    const rows = heldValue(held) as ThreadRows | undefined;

    return rows && { threads: rows.map((row) => threadViewOf(row)) };
  }, [held]);

  return { page, standing: held.standing, retry };
}

export function useManagerThreadsPaged(held: ManagerThreadsHeld | undefined): ManagerThreadsPaged {
  return useManagerThreadsPagedOver(useHostActs(), held);
}
