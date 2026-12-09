import { selectRefusedAgents, useAppStateSlice } from "../use-app-state.js";

const NONE: readonly string[] = [];

export function useFailedAgents(): readonly string[] {
  return useAppStateSlice(selectRefusedAgents) ?? NONE;
}
