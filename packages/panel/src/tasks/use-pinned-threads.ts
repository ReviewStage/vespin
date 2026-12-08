import type { FailureFacts } from "@repo/features/failure-facts";
import { isChatPinned } from "@repo/features/manager-chat-live";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import {
  managerChatPinsQuery,
  managerChatPinsRetryMutation,
  poolRowsRetryMutation,
  useHeld,
} from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { useMessagesFromDevice } from "./thread-rows.js";
import { threadViewOf } from "./use-feed-threads.js";

type Pinned = PoolKindRows[typeof POOL_KIND.MANAGER_PIN];

export interface PinnedThreads {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly failed: boolean;
  readonly failedWith: FailureFacts | undefined;
  readonly retry: () => void;
  readonly fromDevice: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

function stillPinned(row: Omit<Pinned, "pinnedAt">): boolean {
  return isChatPinned(row.root) || row.replies.some(isChatPinned);
}

function useDevicePins(managerId: string | undefined): Omit<PinnedThreads, "fromDevice"> {
  const window = usePoolRows(POOL_KIND.MANAGER_PIN, POOL_INDEX.AGENT, managerId);
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const { mutate: reread } = useMutation(poolRowsRetryMutation());

  const threads = useMemo(
    () =>
      rows?.flatMap(({ pinnedAt: _pinnedAt, ...row }) =>
        stillPinned(row) ? [threadViewOf(row, isChatPinned)] : [],
      ),
    [rows],
  );

  const retry = useCallback(() => {
    if (managerId !== undefined)
      reread({ kind: POOL_KIND.MANAGER_PIN, index: POOL_INDEX.AGENT, value: managerId });
  }, [reread, managerId]);

  return {
    threads,
    failed: window.status === WINDOW_READ.FAILED,
    failedWith: undefined,
    retry,
    heldSome: rows !== undefined,
    heldNewest: rows !== undefined,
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
