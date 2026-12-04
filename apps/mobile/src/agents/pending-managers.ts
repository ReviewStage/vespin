import type { ListedAgent } from "@repo/features/agent-wire";
import {
  managersWithPending,
  type PendingManager,
  pendingAsked,
  pendingLetGo,
  pendingMade,
} from "@repo/features/pending-managers-model";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useEffect, useMemo } from "react";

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

  const drawn = useMemo(
    () => (workspaceId === undefined ? undefined : managersWithPending(managers, all, workspaceId)),
    [managers, all, workspaceId],
  );

  const carried = drawn?.carried ?? NONE_CARRIED;

  useEffect(() => {
    for (const each of carried) managerLetGo(each.key);
  }, [carried]);

  return drawn?.managers ?? managers;
}
