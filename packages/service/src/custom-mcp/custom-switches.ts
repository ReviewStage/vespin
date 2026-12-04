import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { presentedClient } from "@repo/features/client-identity";
import { CUSTOM_MCP_SWITCHES_API_VERSION } from "@repo/features/custom-mcp-wire";
import { integrationConnectionOf } from "@repo/features/integration-wire";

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
