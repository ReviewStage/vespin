import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function workspaceVariablesQuery(workspaceId: string) {
  return liveReadQuery(LIVE_READ.WORKSPACE_ENVIRONMENT, {
    ids: [workspaceId],
    follow: {
      kind: ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW,
      retry: ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY,
      key: { workspaceId },
    },
  });
}
