import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function mcpClientsQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.MCP_CLIENTS,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.MCP_CLIENTS_FOLLOW,
            retry: ACT_KIND.MCP_CLIENTS_RETRY,
            key: undefined,
          },
        },
  );
}
