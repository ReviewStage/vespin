import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function sandboxSizeQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_SANDBOX_SIZE,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.WORKSPACE_SANDBOX_SIZE_FOLLOW,
            retry: ACT_KIND.WORKSPACE_SANDBOX_SIZE_RETRY,
            key: { workspaceId },
          },
        },
  );
}
