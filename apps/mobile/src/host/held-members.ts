import { LIVE_READ } from "@repo/features/live-wire";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { ActPortClient } from "@repo/host/contract";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "./app-state-query.js";
import { useLiveFollow } from "./live-follow.js";

type MembersActs = Pick<
  ActPortClient,
  typeof ACT_KIND.WORKSPACE_MEMBERS_FOLLOW | typeof ACT_KIND.WORKSPACE_MEMBERS_RETRY
>;

export interface HeldMembers {
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly former: readonly FormerMember[] | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useHeldMembersOver(
  acts: MembersActs,
  workspaceId: string | undefined,
): HeldMembers {
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }));

  const { data } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) => {
        const held =
          workspaceId === undefined ? undefined : state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId];

        return {
          members: held?.rows?.members,
          former: held?.rows?.former,
          failed: held?.failed === true,
        };
      },
      [workspaceId],
    ),
  });

  const retry = useCallback(() => {
    if (workspaceId === undefined) return;
    acts[ACT_KIND.WORKSPACE_MEMBERS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch members.", cause),
    );
  }, [acts, workspaceId]);

  return useMemo(
    () => ({
      members: data?.members,
      former: data?.former,
      failed: data?.failed === true,
      retry,
    }),
    [data, retry],
  );
}
