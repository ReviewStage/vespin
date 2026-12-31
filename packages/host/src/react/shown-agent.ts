import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function shownAgentQuery(agentId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.SHOWN_AGENTS,
    agentId === undefined
      ? undefined
      : {
          ids: [agentId],
          follow: {
            kind: ACT_KIND.AGENTS_SHOWN_FOLLOW,
            retry: ACT_KIND.AGENTS_SHOWN_RETRY,
            key: { agentId },
          },
        },
  );
}
