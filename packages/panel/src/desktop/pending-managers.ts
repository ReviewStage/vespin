import type { ListedAgent } from "@repo/features/agent-wire";
import {
  managersWithPending,
  type PendingManager,
  pendingAsked,
  pendingLetGo,
  pendingMade,
} from "@repo/features/pending-managers-model";
import { Store, useSelector } from "@tanstack/react-store";
import { useEffect, useMemo } from "react";

const pending = new Store<readonly PendingManager[]>([]);

const NONE_CARRIED: readonly PendingManager[] = [];

export function managerAsked(manager: PendingManager): void {
  pending.setState((was) => pendingAsked(was, manager));
}

export function managerMade(key: string, agentId: string): void {
  pending.setState((was) => pendingMade(was, key, agentId));
}

export function managerLetGo(key: string): void {
  pending.setState((was) => pendingLetGo(was, key));
}

export function useWithPendingManagers(
  workspaceId: string | undefined,
  managers: readonly ListedAgent[] | undefined,
): readonly ListedAgent[] | undefined {
  const all = useSelector(pending, (state) => state);

  const drawn = useMemo(
    () =>
      managers === undefined || workspaceId === undefined
        ? undefined
        : managersWithPending(managers, all, workspaceId),
    [managers, all, workspaceId],
  );

  const carried = drawn?.carried ?? NONE_CARRIED;

  useEffect(() => {
    for (const each of carried) managerLetGo(each.key);
  }, [carried]);

  return drawn?.managers ?? managers;
}
