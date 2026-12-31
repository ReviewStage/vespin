import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function workspaceInvitationsQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_INVITATIONS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW,
            retry: ACT_KIND.WORKSPACE_INVITATIONS_RETRY,
            key: { workspaceId },
          },
        },
  );
}
