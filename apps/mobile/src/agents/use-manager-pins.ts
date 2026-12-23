import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectAccountId,
  selectListedThreads,
  selectManagerChatPins,
  selectPinnedMessages,
  selectSyncApplied,
} from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { pinnedThreadsOf } from "@repo/host/thread-view";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useAgentRow } from "../tasks/task-windows.js";

const notHeld = () => undefined;

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ManagerPinsHeld {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => Promise<void>;
}

function useDevicePins(managerId: string | undefined): ManagerPinsHeld {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const readerId = managerId === undefined ? undefined : accountId;

  useLiveFollow(managerId, (value) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW]({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.PINNED, value }),
  );
  useLiveFollow(readerId, (value) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW]({
      kind: POOL_KIND.MANAGER_THREAD,
      index: POOL_INDEX.WHOLE,
      value,
    }),
  );

  const selectMessages = useMemo(
    () => (managerId === undefined ? notHeld : selectPinnedMessages(managerId)),
    [managerId],
  );

  const selectListed = useMemo(
    () => (readerId === undefined ? notHeld : selectListedThreads(readerId)),
    [readerId],
  );

  const held = useHeld(selectMessages);
  const messages = heldValue(held);
  const listed = heldValue(useHeld(selectListed));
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

  const retry = useCallback(async () => {
    if (managerId === undefined) return;

    try {
      await acts[ACT_KIND.POOL_ROWS_RETRY]({
        kind: POOL_KIND.MESSAGE,
        index: POOL_INDEX.PINNED,
        value: managerId,
      });
    } catch (cause) {
      console.error("The Manager's pinned threads were not read again.", cause);
    }
  }, [acts, managerId]);

  return { threads, standing: held.standing, retry };
}

function useServicePins(managerId: string | undefined): ManagerPinsHeld {
  const acts = useHostActs();
  useLiveFollow(managerId, (agentId) =>
    acts[ACT_KIND.AGENTS_MANAGER_CHAT_PINS_FOLLOW]({ agentId }),
  );

  const select = useMemo(
    () => (managerId === undefined ? notHeld : selectManagerChatPins(managerId)),
    [managerId],
  );

  const held = useHeld(select);

  const retry = useCallback(async () => {
    if (managerId === undefined) return;

    try {
      await acts[ACT_KIND.AGENTS_MANAGER_CHAT_PINS_RETRY]({ agentId: managerId });
    } catch (cause) {
      console.error("The Manager's pinned threads were not read again.", cause);
    }
  }, [acts, managerId]);

  return { threads: heldValue(held)?.threads, standing: held.standing, retry };
}

export function useManagerPins(managerId: string | undefined): ManagerPinsHeld {
  const { data: fromDevice } = useQuery({ ...appStateQuery, select: SELECT_MESSAGES_APPLIED });
  const device = useDevicePins(fromDevice === true ? managerId : undefined);
  const service = useServicePins(fromDevice === true ? undefined : managerId);

  return fromDevice === true ? device : service;
}
