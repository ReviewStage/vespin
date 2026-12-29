import type { TaskAgentPin } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { appState, useAppState } from "../host/use-app-state.js";

const NO_PINS: readonly TaskAgentPin[] = [];

function selectAgentPins(state: AppStateSnapshot): readonly TaskAgentPin[] {
  return state.tasks.taskAgentPins ?? NO_PINS;
}

export function useAgentPins(): readonly TaskAgentPin[] {
  return useAppState(selectAgentPins) ?? NO_PINS;
}

export function useAgentPinned(agentId: string): boolean {
  return useAgentPins().some((pin) => pin.agentId === agentId);
}

export function agentPinnedNow(agentId: string): boolean {
  const state = appState.now();

  return state !== undefined && selectAgentPins(state).some((pin) => pin.agentId === agentId);
}
