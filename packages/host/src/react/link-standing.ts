import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function linkStandingQuery(workspaceId: string | undefined, address: string | undefined) {
  return liveReadQuery(
    LIVE_READ.LINK_STANDINGS,
    workspaceId === undefined || address === undefined
      ? undefined
      : {
          ids: [workspaceId, address],
          follow: {
            kind: ACT_KIND.TASKS_LINK_STANDING_FOLLOW,
            key: { workspaceId, address },
          },
        },
  );
}
