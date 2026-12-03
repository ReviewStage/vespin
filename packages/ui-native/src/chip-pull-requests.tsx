// chip-pull-requests.tsx -- the pull requests a task's own agents opened, as the task's rows hold them, which a pull request's chip in a line of words reads for its long press preview, how its checks went among them.

import type { AgentPullRequest } from "@repo/features/agent-wire";
import { createContext, type ReactNode, useContext } from "react";

/** The pull request a task's agent opened that a GitHub page names (`syncedPullRequestAt`); none where none of its agents opened it. */
export type ChipPullRequestOf = (page: string) => AgentPullRequest | undefined;

const noPullRequest: ChipPullRequestOf = () => undefined;

const ChipPullRequestsContext = createContext<ChipPullRequestOf>(noPullRequest);

/**
 * Hands every line of words under it the pull requests the page's task's
 * own agents opened, so a chip naming one lifts what the task's row holds of
 * it, its checks among them, as the panel's card says them for a pull
 * request one of the plan's agents opened; a page of no task hands none.
 */
export function ChipPullRequestsProvider({
  pullRequestOf,
  children,
}: {
  readonly pullRequestOf: ChipPullRequestOf;
  readonly children: ReactNode;
}) {
  return <ChipPullRequestsContext value={pullRequestOf}>{children}</ChipPullRequestsContext>;
}

/** What a task's agent's own pull request a chip's page names says; nothing outside a `ChipPullRequestsProvider`, or for any other page. */
export function useChipPullRequest(page: string | undefined): AgentPullRequest | undefined {
  const pullRequestOf = useContext(ChipPullRequestsContext);

  return page === undefined ? undefined : pullRequestOf(page);
}
