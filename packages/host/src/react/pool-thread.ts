import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function poolThreadQuery(agentId: string | undefined, root: string | undefined) {
  return liveReadQuery(
    LIVE_READ.POOL_THREAD,
    agentId === undefined || agentId === "" || root === undefined || root === ""
      ? undefined
      : {
          ids: [agentId, root],
          follow: {
            kind: ACT_KIND.POOL_THREAD_FOLLOW,
            retry: ACT_KIND.POOL_THREAD_RETRY,
            key: { agentId, root },
          },
        },
  );
}
