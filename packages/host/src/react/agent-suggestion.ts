import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function agentSuggestionQuery(agentId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.AGENT_SUGGESTION,
    agentId === undefined
      ? undefined
      : {
          ids: [agentId],
          follow: {
            kind: ACT_KIND.AGENTS_SUGGESTION_FOLLOW,
            retry: ACT_KIND.AGENTS_SUGGESTION_RETRY,
            key: { agentId },
          },
        },
  );
}
