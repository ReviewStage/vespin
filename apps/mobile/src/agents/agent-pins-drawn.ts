/**
 * agent-pins-drawn.ts -- which agents stand pinned as the phone draws them: the document's pins, with the pins pressed here laid over them until the service answers, so a Manager pinned or unpinned moves in the press's own frame.
 *
 * The host draws a pin over its read before it sends it, but the Managers'
 * section and every Pin or Unpin read the pins off the document, which
 * carries the draw only on the host's next delivery, behind whatever else
 * the host draws on the one JavaScript thread. So each reads them through
 * `useDrawnAgentPins` or `useAgentPinned`, over one book of the pins still
 * out, which `sendAgentPin` keeps (`@repo/features/workspace-managers-model`'s
 * `agentPinsWith`).
 */

import type { TaskAgentPin } from "@repo/features/task-wire";
import { agentPinsWith, type PendingAgentPin } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import type { useHostActs } from "../host/host-provider.js";

type HostActs = ReturnType<typeof useHostActs>;

/** No agent pinned, the same array every render. */
const NO_PINS: readonly TaskAgentPin[] = [];

/** The pins pressed and not yet answered, by agent, one book for every screen. */
const PENDING = heldValue<ReadonlyMap<string, PendingAgentPin>>(new Map());

/** The agents the document holds pinned. */
function selectAgentPins(state: AppStateSnapshot): readonly TaskAgentPin[] {
  return state.tasks.taskAgentPins ?? NO_PINS;
}

/** The agents pinned, the document's with the pins still out laid over them. */
export function useDrawnAgentPins(): readonly TaskAgentPin[] {
  const { data: pins = NO_PINS } = useQuery({ ...appStateQuery, select: selectAgentPins });
  const pending = useHeldValue(PENDING);

  return useMemo(() => agentPinsWith(pins, pending), [pins, pending]);
}

/** Whether the agent `agentId` names stands pinned, a pin still out included. */
export function useAgentPinned(agentId: string): boolean {
  const pins = useDrawnAgentPins();

  return pins.some((pin) => pin.agentId === agentId);
}

/** Pins or unpins the agent on `taskId` (none for a Manager on none) (`AGENTS_PIN`), drawn at once and let go once the service answers, unless a newer press on it was made since. */
export function sendAgentPin(
  acts: HostActs,
  agentId: string,
  taskId: string | null,
  pinned: boolean,
): Promise<Awaited<ReturnType<HostActs[typeof ACT_KIND.AGENTS_PIN]>>> {
  const pressed: PendingAgentPin = { pinned, taskId, at: Date.now() };
  PENDING.set(new Map(PENDING.read()).set(agentId, pressed));

  return Promise.resolve(acts[ACT_KIND.AGENTS_PIN]({ agentId, pinned })).finally(() => {
    const held = PENDING.read();

    if (held.get(agentId) !== pressed) return;
    const left = new Map(held);
    left.delete(agentId);
    PENDING.set(left);
  });
}
