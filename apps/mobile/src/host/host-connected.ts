import { networkConnected } from "@repo/host/app-state";
import { appState } from "./use-app-state.js";

export function hostConnected(): boolean {
  const state = appState.now();

  return state === undefined || networkConnected(state.network);
}
