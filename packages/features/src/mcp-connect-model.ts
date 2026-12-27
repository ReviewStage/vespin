import type { McpClient } from "./mcp-client-wire.js";
import {
  cursorInstallUrl,
  MCP_ADD_COMMAND,
  MCP_COMMAND_AGENT,
  MCP_SERVER_NAME,
  shellLine,
} from "./mcp-connect.js";
import { CONNECT_AGENT, type ConnectAgent } from "./write-via.js";

export type ConnectStep = { readonly next: string } & (
  | { readonly command: (serverUrl: string) => string }
  | { readonly install: { readonly label: string; readonly url: (serverUrl: string) => string } }
  | { readonly address: true }
);

export const CONNECT_STEP: Readonly<Record<ConnectAgent, ConnectStep>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: {
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.CLAUDE_CODE](serverUrl)),
    next: "Run in a terminal, then type /mcp in Claude Code to sign in.",
  },
  [CONNECT_AGENT.CODEX]: {
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.CODEX](serverUrl)),
    next: "Run in a terminal, then sign in from your browser.",
  },
  [CONNECT_AGENT.CURSOR]: {
    install: { label: "Open in Grok Build", url: cursorInstallUrl },
    next: `Sign in to ${MCP_SERVER_NAME} from Grok Build's MCP settings.`,
  },
  [CONNECT_AGENT.VS_CODE]: {
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.VS_CODE](serverUrl)),
    next: `Run in a terminal, then start ${MCP_SERVER_NAME} from VS Code's MCP servers.`,
  },
  [CONNECT_AGENT.CLAUDE]: {
    address: true,
    next: "In Claude, add it under Customize › Connectors.",
  },
  [CONNECT_AGENT.CHATGPT]: {
    address: true,
    next: "In ChatGPT, add it under Plugins › Add custom MCP server.",
  },
  [CONNECT_AGENT.OTHER]: {
    address: true,
    next: "Add it to any app that supports remote MCP servers.",
  },
};

export type McpGrants = ReadonlyMap<string, McpClient["allowedAt"]>;

export function mcpGrantsOf(clients: readonly McpClient[]): McpGrants {
  return new Map(clients.map((client) => [client.clientId, client.allowedAt]));
}

export function grantedSince(before: McpGrants, clients: readonly McpClient[]): boolean {
  return clients.some((client) => before.get(client.clientId) !== client.allowedAt);
}
