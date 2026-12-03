import { type ChipPullRequestOf, syncedPullRequestAt } from "@repo/ui-native";
import { useCallback } from "react";
import { useTaskPullRequestsRow } from "./task-windows.js";

const NO_PULL_REQUESTS: readonly never[] = [];

/** Every pull request a task's agents opened, as its row holds them, each agent's every one and not only the one its row marks, by the GitHub page a chip names, for a page's `ChipPullRequestsProvider`; none on no task. */
export function useChipPullRequests(taskId: string | undefined): ChipPullRequestOf {
  const pullRequests = useTaskPullRequestsRow(taskId)?.pullRequests ?? NO_PULL_REQUESTS;

  return useCallback((page: string) => syncedPullRequestAt(pullRequests, page), [pullRequests]);
}
