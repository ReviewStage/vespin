import { selectDeveloperMode } from "@repo/host/app-state-reads";
import { useAppState } from "./host/use-app-state.js";

export function useDeveloperMode(): boolean {
  return useAppState(selectDeveloperMode) === true;
}
