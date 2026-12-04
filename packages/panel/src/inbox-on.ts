import { useQuery } from "@tanstack/react-query";
import { appStateQuery, selectInboxOn } from "./use-app-state.js";

export function useInboxOn(): boolean {
  return useQuery({ ...appStateQuery, select: selectInboxOn }).data !== false;
}
