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

const NO_PINS: readonly TaskAgentPin[] = [];

const PENDING = heldValue<ReadonlyMap<string, PendingAgentPin>>(new Map());

function selectAgentPins(state: AppStateSnapshot): readonly TaskAgentPin[] {
  return state.tasks.taskAgentPins ?? NO_PINS;
}

export function useDrawnAgentPins(): readonly TaskAgentPin[] {
  const { data: pins = NO_PINS } = useQuery({ ...appStateQuery, select: selectAgentPins });
  const pending = useHeldValue(PENDING);

  return useMemo(() => agentPinsWith(pins, pending), [pins, pending]);
}

export function useAgentPinned(agentId: string): boolean {
  const pins = useDrawnAgentPins();

  return pins.some((pin) => pin.agentId === agentId);
}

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
