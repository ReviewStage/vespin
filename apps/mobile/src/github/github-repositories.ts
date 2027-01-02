import { signedInAccountId } from "@repo/credentials/snapshot";
import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  githubTokenQuery,
  repositoryListQuery,
  tokenRepositoriesQuery,
  useAppState,
  useRead,
  useTransportLiveRead,
} from "@repo/host/react";

const NONE_LISTED: readonly WorkspaceTokenRepository[] = [];

export function useGitHubListing(workspaceId: string) {
  const { held, retry } = useTransportLiveRead(repositoryListQuery(workspaceId));

  return {
    answer: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: () => void retry(),
  };
}

export function useTokenRepositories(workspaceId: string) {
  const { held, retry } = useTransportLiveRead(tokenRepositoriesQuery(workspaceId));
  const rows = heldValue(held);

  return {
    listed: rows ?? NONE_LISTED,
    read: rows !== undefined,
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: () => void retry(),
  };
}

export function useHoldsGitHubToken(): boolean {
  const accountId = signedInAccountId(useAppState(selectAccount));
  const token = heldValue(useRead(githubTokenQuery(accountId)))?.token;

  return token !== undefined && token !== null && token.sending !== true;
}
