import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { selectReaderThreads } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { poolRowsQuery } from "../live-reads.js";
import { useAppStateSlice } from "../use-app-state.js";

const notHeld = (): undefined => undefined;

export function useReaderThreads(readerId: string | undefined): HeldRead<ManagerThreadsPageView> {
  useQuery({
    ...poolRowsQuery(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId),
    notifyOnChangeProps: [],
  });

  const read = useAppStateSlice(readerId === undefined ? notHeld : selectReaderThreads(readerId));

  return useMemo(() => heldRead(read), [read]);
}

export function threadIn(
  page: ManagerThreadsPageView | undefined,
  agentId: string,
  root: string | undefined,
): ManagerThreadView | undefined {
  return page?.threads.find((each) => each.agentId === agentId && each.rootId === root);
}

export function useReaderThreadsPage(
  readerId: string | undefined,
): ManagerThreadsPageView | undefined {
  return heldValue(useReaderThreads(readerId));
}
