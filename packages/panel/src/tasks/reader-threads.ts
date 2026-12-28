import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { selectReaderThreads } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { managerThreadsQuery, poolRowsQuery, useHeld } from "../live-reads.js";
import { useAppStateSlice } from "../use-app-state.js";
import { useMessagesFromDevice } from "./thread-rows.js";

const notHeld = (): undefined => undefined;

export function useReaderThreads(readerId: string | undefined): HeldRead<ManagerThreadsPageView> {
  const fromDevice = useMessagesFromDevice();
  const service = useHeld(managerThreadsQuery(fromDevice ? undefined : readerId));

  useQuery({
    ...poolRowsQuery(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, fromDevice ? readerId : undefined),
    notifyOnChangeProps: [],
  });

  const read = useAppStateSlice(
    fromDevice && readerId !== undefined ? selectReaderThreads(readerId) : notHeld,
  );

  const device = useMemo(() => heldRead(read), [read]);

  return fromDevice ? device : service;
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
