import type { FailureFacts } from "@repo/features/failure-facts";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { pinnedThreadsOf } from "@repo/host/thread-view";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import {
  managerChatPinsQuery,
  managerChatPinsRetryMutation,
  poolRowsRetryMutation,
  useHeld,
} from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAppStateSlice } from "../use-app-state.js";
import { useMessagesFromDevice } from "./thread-rows.js";

export interface PinnedThreads {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly failed: boolean;
  readonly failedWith: FailureFacts | undefined;
  readonly retry: () => void;
  readonly fromDevice: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

const NOT_LISTED: readonly PoolKindRows[typeof POOL_KIND.MANAGER_THREAD][] = [];

function useDevicePins(managerId: string | undefined): Omit<PinnedThreads, "fromDevice"> {
  const window = usePoolRows(POOL_KIND.MESSAGE, POOL_INDEX.PINNED, managerId);
  const messages = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const readerId = useAppStateSlice(selectAccountId);

  const listing = usePoolRows(
    POOL_KIND.MANAGER_THREAD,
    POOL_INDEX.WHOLE,
    managerId === undefined ? undefined : readerId,
  );

  const listed = listing.status === WINDOW_READ.ROWS ? listing.rows : NOT_LISTED;
  const manager = useTaskListRow(useTaskListCollections().agents, managerId);
  const title = manager?.title ?? null;
  const face = manager?.face ?? null;
  const { mutate: reread } = useMutation(poolRowsRetryMutation());

  const threads = useMemo(
    () =>
      messages === undefined
        ? undefined
        : pinnedThreadsOf({ messages, listed, manager: { title, face } }),
    [messages, listed, title, face],
  );

  const retry = useCallback(() => {
    if (managerId !== undefined)
      reread({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.PINNED, value: managerId });
  }, [reread, managerId]);

  return {
    threads,
    failed: window.status === WINDOW_READ.FAILED,
    failedWith: undefined,
    retry,
    heldSome: messages !== undefined,
    heldNewest: messages !== undefined,
  };
}

function useServicePins(managerId: string | undefined): Omit<PinnedThreads, "fromDevice"> {
  const read = useHeld(managerChatPinsQuery(managerId));
  const { mutate: reread } = useMutation(managerChatPinsRetryMutation());
  const page = heldValue(read);

  const retry = useCallback(() => {
    if (managerId !== undefined) reread({ agentId: managerId });
  }, [reread, managerId]);

  return {
    threads: page?.threads,
    failed: read.standing === HELD_STANDING.NEVER_FAILED,
    failedWith: read.standing === HELD_STANDING.NEVER_FAILED ? read.cause : undefined,
    retry,
    heldSome: page !== undefined,
    heldNewest: read.standing === HELD_STANDING.LIVE,
  };
}

export function usePinnedThreads(managerId: string): PinnedThreads {
  const fromDevice = useMessagesFromDevice();
  const device = useDevicePins(fromDevice ? managerId : undefined);
  const service = useServicePins(fromDevice ? undefined : managerId);

  return { ...(fromDevice ? device : service), fromDevice };
}
