import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { memoriesHolder } from "../app-state.js";
import { liveReadQuery } from "./live-read-query.js";

export function memoriesQuery(workspaceId: string | undefined, managerId?: string) {
  return liveReadQuery(
    LIVE_READ.MEMORIES,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId, memoriesHolder(managerId)],
          follow: {
            kind: ACT_KIND.MEMORIES_FOLLOW,
            retry: ACT_KIND.MEMORIES_RETRY,
            key: { workspaceId, ...(managerId !== undefined && { managerId }) },
          },
        },
  );
}
