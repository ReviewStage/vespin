import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import { HELD_STANDING, type HeldRead, heldValue, standingHolds } from "@repo/host/held-read";
import { tokenRepositoriesQuery, useTransportLiveRead } from "@repo/host/react";

export const TOKEN_REPOSITORIES_READ = {
  READING: "reading",
  FAILED: "failed",
  READY: "ready",
} as const;

type TokenRepositoriesRead = (typeof TOKEN_REPOSITORIES_READ)[keyof typeof TOKEN_REPOSITORIES_READ];

export interface TokenRepositories {
  readonly read: TokenRepositoriesRead;
  readonly error: unknown;
  readonly listed: readonly WorkspaceTokenRepository[];
  readonly retry: () => void;
  readonly retrying: boolean;
}

function tokenRepositoriesReadOf(
  held: HeldRead<readonly WorkspaceTokenRepository[]>,
): TokenRepositoriesRead {
  if (standingHolds(held.standing)) return TOKEN_REPOSITORIES_READ.READY;

  return held.standing === HELD_STANDING.NEVER_FAILED
    ? TOKEN_REPOSITORIES_READ.FAILED
    : TOKEN_REPOSITORIES_READ.READING;
}

const NONE_LISTED: readonly WorkspaceTokenRepository[] = [];

export function useTokenRepositories(workspaceId: string): TokenRepositories {
  const { held, retry, retrying } = useTransportLiveRead(tokenRepositoriesQuery(workspaceId));

  return {
    read: tokenRepositoriesReadOf(held),
    error: held,
    listed: heldValue(held) ?? NONE_LISTED,
    retry,
    retrying,
  };
}
