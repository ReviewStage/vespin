import type { ListedAgent } from "@repo/features/agent-wire";
import {
  managersWithPending,
  type PendingManager,
  pendingAsked,
  pendingLetGo,
  pendingMade,
} from "@repo/features/pending-managers-model";
import { selectAccountId } from "@repo/host/app-state-reads";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";

const pending = heldValue<readonly PendingManager[]>([]);

const NONE_CARRIED: readonly PendingManager[] = [];

export function managerAsked(manager: PendingManager): void {
  pending.set(pendingAsked(pending.read(), manager));
}

export function managerMade(key: string, agentId: string): void {
  pending.set(pendingMade(pending.read(), key, agentId));
}

export function managerLetGo(key: string): void {
  pending.set(pendingLetGo(pending.read(), key));
}

export function useWithPendingManagers(
  workspaceId: string | undefined,
  managers: readonly ListedAgent[],
): readonly ListedAgent[] {
  const all = useHeldValue(pending);
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const drawn = useMemo(
    () =>
      workspaceId === undefined
        ? undefined
        : managersWithPending(managers, all, { workspaceId, accountId }),
    [managers, all, workspaceId, accountId],
  );

  const carried = drawn?.carried ?? NONE_CARRIED;

  useEffect(() => {
    for (const each of carried) managerLetGo(each.key);
  }, [carried]);

  return drawn?.managers ?? managers;
}
