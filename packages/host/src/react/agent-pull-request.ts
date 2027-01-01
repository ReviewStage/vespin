import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function agentPullRequestQuery(agentId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.PULL_REQUEST_PUBLISHED,
    agentId === undefined
      ? undefined
      : {
          ids: [agentId],
          follow: {
            kind: ACT_KIND.AGENTS_PULL_REQUEST_FOLLOW,
            retry: ACT_KIND.AGENTS_PULL_REQUEST_RETRY,
            key: { agentId },
          },
        },
  );
}
