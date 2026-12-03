/**
 * pending-managers.ts -- a New Manager still on its way behind Instant surfaces, in the panel: the dialog closes on Create, and the Manager stands in the sidebar's Managers as Starting until the list carries the Manager the service made, which takes its slot (`@repo/features/pending-managers-model`).
 */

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

/** Stands a Manager asked for under its key, until it is answered and carried, or refused. */
export function managerAsked(manager: PendingManager): void {
  pending.setState((was) => pendingAsked(was, manager));
}

/** The Manager the service made for `key`, whose row stands until the list carries it. */
export function managerMade(key: string, agentId: string): void {
  pending.setState((was) => pendingMade(was, key, agentId));
}

/** Lets go of the Manager asked for under `key`, refused or carried. */
export function managerLetGo(key: string): void {
  pending.setState((was) => pendingLetGo(was, key));
}

/** `managers` with a row for each Manager of `workspaceId` still on its way that they do not carry yet; one they carry is let go of after the render that drew it in its row's place. */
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
