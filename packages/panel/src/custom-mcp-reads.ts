/**
 * custom-mcp-reads.ts -- the member's own MCP servers as the window reads them: Settings' Custom servers, and the switches an agent is handed them by.
 *
 * One read, keyed by the account, asked through the host's act
 * (`CUSTOM_MCP_SERVERS_READ`), so a server Settings adds or removes lays its
 * answer over the same entry the agents' switches read. It reads again on
 * regained focus, which is how the member comes back from an OAuth server's
 * sign-in in the browser, and never tries again on its own.
 */

import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import { askAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";

/** The member's servers as the service lists them, for the account signed in; none is read while no account is. */
export function customMcpServersQuery(accountId: string | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CUSTOM_MCP_SERVERS, accountId],
    queryFn: () => askAct(ACT_KIND.CUSTOM_MCP_SERVERS_READ),
    enabled: accountId !== undefined,
    retry: false,
    refetchOnWindowFocus: true,
  });
}
