import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function personMachinesQuery(workspaceId: string | undefined, userId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.PERSON_MACHINES,
    workspaceId === undefined || userId === undefined
      ? undefined
      : {
          ids: [workspaceId, userId],
          follow: {
            kind: ACT_KIND.WORKSPACE_PERSON_MACHINES_FOLLOW,
            retry: ACT_KIND.WORKSPACE_PERSON_MACHINES_RETRY,
            key: { workspaceId, userId },
          },
        },
  );
}
