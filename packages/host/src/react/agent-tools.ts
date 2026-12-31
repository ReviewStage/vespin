import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function agentWorkspaceToolsQuery(agentId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_TOOLS,
    agentId === undefined
      ? undefined
      : {
          ids: [agentId],
          follow: {
            kind: ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW,
            retry: ACT_KIND.AGENTS_WORKSPACE_TOOLS_RETRY,
            key: { agentId },
          },
        },
  );
}
