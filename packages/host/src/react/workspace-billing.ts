import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function workspaceBillingQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_BILLING,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.WORKSPACE_BILLING_FOLLOW,
            retry: ACT_KIND.WORKSPACE_BILLING_RETRY,
            key: { workspaceId },
          },
        },
  );
}
