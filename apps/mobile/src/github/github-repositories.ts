import { signedInAccountId } from "@repo/credentials/snapshot";
import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectRepositoryList } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";

const NONE_LISTED: readonly WorkspaceTokenRepository[] = [];

export function useGitHubListing(workspaceId: string) {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.TASKS_REPOSITORIES_FOLLOW]({ workspaceId: id }));
  const held = useHeld(useMemo(() => selectRepositoryList(workspaceId), [workspaceId]));

  return {
    answer: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: () =>
      void acts[ACT_KIND.TASKS_REPOSITORIES_RETRY]({ workspaceId }).catch(
        logRefused("Reading the repositories again"),
      ),
  };
}

export function useTokenRepositories(workspaceId: string) {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.TOKEN_REPOSITORIES][workspaceId],
      [workspaceId],
    ),
  );

  const rows = heldValue(held);

  return {
    listed: rows ?? NONE_LISTED,
    read: rows !== undefined,
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: () =>
      void acts[ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY]({ workspaceId }).catch(
        logRefused("Reading the token repositories again"),
      ),
  };
}

export function useHoldsGitHubToken(): boolean {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  useLiveFollow(accountId, () => acts[ACT_KIND.GITHUB_TOKEN_FOLLOW]());

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        accountId === undefined ? undefined : state[LIVE_READ.GITHUB_TOKEN][accountId],
      [accountId],
    ),
  );

  const token = heldValue(held)?.token;

  return token !== undefined && token !== null && token.sending !== true;
}
