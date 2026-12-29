import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import { askAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";

export function customMcpServersQuery(
  accountId: string | undefined,
  workspaceId: string | undefined,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CUSTOM_MCP_SERVERS, accountId, workspaceId],
    queryFn: () =>
      askAct(ACT_KIND.CUSTOM_MCP_SERVERS_READ, workspaceId === undefined ? {} : { workspaceId }),
    enabled: accountId !== undefined,
    retry: false,
    refetchOnWindowFocus: true,
  });
}
