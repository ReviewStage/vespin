import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useTransportLiveRead, workspaceMembersQuery } from "@repo/host/react";

import { useMemo } from "react";

export interface HeldMembers {
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly former: readonly FormerMember[] | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useHeldMembers(workspaceId: string | undefined): HeldMembers {
  const { held, retry } = useTransportLiveRead(workspaceMembersQuery(workspaceId));

  return useMemo(() => {
    const people = heldValue(held);

    return {
      members: people?.members,
      former: people?.former,
      failed: held.standing === HELD_STANDING.NEVER_FAILED,
      retry: () => void retry(),
    };
  }, [held, retry]);
}
