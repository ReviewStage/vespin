import { selectInboxOn, useAppStateSlice } from "./use-app-state.js";

export function useInboxOn(): boolean {
  return useAppStateSlice(selectInboxOn) !== false;
}
