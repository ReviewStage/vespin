import { createContext, type ReactNode, useContext } from "react";
import type { SyncedPullRequest } from "./row-preview-model.js";

export type ChipPullRequestOf = (page: string) => SyncedPullRequest | undefined;

const noPullRequest: ChipPullRequestOf = () => undefined;

const ChipPullRequestsContext = createContext<ChipPullRequestOf>(noPullRequest);

export function ChipPullRequestsProvider({
  pullRequestOf,
  children,
}: {
  readonly pullRequestOf: ChipPullRequestOf;
  readonly children: ReactNode;
}) {
  return <ChipPullRequestsContext value={pullRequestOf}>{children}</ChipPullRequestsContext>;
}

export function useChipPullRequest(page: string | undefined): SyncedPullRequest | undefined {
  const pullRequestOf = useContext(ChipPullRequestsContext);

  return page === undefined ? undefined : pullRequestOf(page);
}
