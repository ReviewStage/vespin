import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function workspaceMembersQuery(
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_MEMBERS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.WORKSPACE_MEMBERS_FOLLOW,
            retry: ACT_KIND.WORKSPACE_MEMBERS_RETRY,
            key: { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}
