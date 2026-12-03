/**
 * pending-managers.ts -- a New Manager still on its way behind Instant surfaces, on the phone: the sheet closes on Create, and the Manager stands in DMs as Starting until the list carries the Manager the service made, which takes its slot (`@repo/features/pending-managers-model`).
 */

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

/** Stands a Manager asked for under its key, until it is answered and carried, or refused. */
export function managerAsked(manager: PendingManager): void {
  pending.set(pendingAsked(pending.read(), manager));
}

/** The Manager the service made for `key`, whose row stands until the list carries it. */
export function managerMade(key: string, agentId: string): void {
  pending.set(pendingMade(pending.read(), key, agentId));
}

/** Lets go of the Manager asked for under `key`, refused or carried. */
export function managerLetGo(key: string): void {
  pending.set(pendingLetGo(pending.read(), key));
}

/** `managers` with a row for each Manager of `workspaceId` still on its way that they do not carry yet; one they carry is let go of after the render that drew it in its row's place. */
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
