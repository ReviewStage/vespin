import { Predicate } from "effect";
import type { AcpToolCall } from "./acp.js";
import type { AcpCallReader } from "./acp-permissions.js";

const MCP_TOOL_PREFIX = "mcp_";

const RUN_TITLE_PREFIX = "Run ";

const CALL_MCP_TOOL = "call_mcp_tool";

export function toolNameOf(call: {
  readonly name?: string | null | undefined;
  readonly title?: string | null | undefined;
}): string | undefined {
  if (call.name !== undefined && call.name !== null) return call.name;

  return call.title?.startsWith(RUN_TITLE_PREFIX)
    ? call.title.slice(RUN_TITLE_PREFIX.length)
    : undefined;
}

function callsServer(call: AcpToolCall, servers: readonly string[]): boolean {
  const tool = toolNameOf(call);

  if (tool === CALL_MCP_TOOL) {
    const server = call.rawInput?.ServerName;

    return Predicate.isString(server) && servers.includes(server);
  }

  if (tool === undefined || !tool.startsWith(MCP_TOOL_PREFIX)) return false;

  return servers.some((server) =>
    [server, server.replaceAll("-", "_")].some((name) =>
      tool.startsWith(`${MCP_TOOL_PREFIX}${name}_`),
    ),
  );
}

export const AGY_CALLS: AcpCallReader = {
  commandOf: ({ rawInput }) =>
    Predicate.isString(rawInput?.CommandLine) ? rawInput.CommandLine : undefined,
  pathsOf: ({ locations }) => (locations ?? []).map((location) => location.path),
  nameOf: ({ name }) => name,
  callsServer,
};
