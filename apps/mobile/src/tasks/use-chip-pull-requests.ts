import { type ChipPullRequestOf, syncedPullRequestAt } from "@repo/ui-native";
import { useCallback } from "react";
import { useTaskAgentPullRequests } from "./task-windows.js";

/** Every pull request a task's agents opened, archived agents' among them, each as whole as the rows hold it (`useTaskAgentPullRequests`), by the GitHub page a chip names, for a page's `ChipPullRequestsProvider`; none on no task. */
export function useChipPullRequests(taskId: string | undefined): ChipPullRequestOf {
  const pullRequests = useTaskAgentPullRequests(taskId);

  return useCallback((page: string) => syncedPullRequestAt(pullRequests, page), [pullRequests]);
}
