import { selectRun, useAppStateSlice } from "./use-app-state.js";

export function useRepositoryPictures(): boolean {
  return useAppStateSlice(selectRun)?.fixtureMode !== true;
}
