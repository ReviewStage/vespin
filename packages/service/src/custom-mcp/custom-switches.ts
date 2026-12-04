/**
 * custom-switches.ts -- an agent's switched-off servers as a client writes them, with a member's own servers' switches kept where an older client could not hold them.
 *
 * A client older than `CUSTOM_MCP_SWITCHES_API_VERSION` drops every name no
 * built-in integration goes by as it reads an agent's switched-off servers,
 * so the list it writes back would turn the agent's custom servers on
 * again. Its list is taken for the built-in integrations alone, and the
 * custom names the agent already held off stay off; a client that names no
 * version, such as a script, is read as such an older one. A newer client
 * holds the whole list and writes it as it stands. A merge past the bound
 * an agent's list holds is refused rather than cut, so no switch a member
 * turned off comes back on unasked.
 */

import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { presentedClient } from "@repo/features/client-identity";
import { CUSTOM_MCP_SWITCHES_API_VERSION } from "@repo/features/custom-mcp-wire";
import { integrationConnectionOf } from "@repo/features/integration-wire";

/** The switched-off servers to store for an agent, from the list a client wrote and the one it held; undefined past the bound. */
export function switchedOffServers(
  request: Request,
  standing: readonly string[],
  written: readonly string[],
): readonly string[] | undefined {
  const client = presentedClient(request.headers);

  if (client !== undefined && client.apiVersion >= CUSTOM_MCP_SWITCHES_API_VERSION) return written;

  const kept = standing.filter(
    (name) => integrationConnectionOf(name) === undefined && !written.includes(name),
  );

  const merged = [...written, ...kept];

  return merged.length > AGENT_BOUNDS.MAX_SERVERS ? undefined : merged;
}
