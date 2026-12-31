import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function agentFollowersQuery(workspaceId: string | undefined, agentId: string) {
  return liveReadQuery(
    LIVE_READ.AGENT_FOLLOWERS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId, agentId],
          follow: {
            kind: ACT_KIND.AGENTS_FOLLOWERS_FOLLOW,
            retry: ACT_KIND.AGENTS_FOLLOWERS_RETRY,
            key: { workspaceId, agentId },
          },
        },
  );
}

export function machinesQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.MACHINES,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.MACHINES_FOLLOW,
            retry: ACT_KIND.MACHINES_RETRY,
            key: undefined,
          },
        },
  );
}
