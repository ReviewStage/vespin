import { MCP_ACCESS_TOKEN_MINUTES, type McpClient } from "./mcp-client-wire.js";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "./oauth-client-ids.js";
import { ON_THIS_COMPUTER, oauthRedirectDestination } from "./oauth-consent.js";
import { PRODUCT_NAME } from "./product-name.js";
import { type Noun, noneYetWords } from "./words.js";

const CONNECTED_APP: Noun = { one: "connected app", many: "connected apps" };

export const MCP_CLIENTS_WORDS = {
  TITLE: "MCP",
  CAPTION: `Use ${PRODUCT_NAME} from Claude Code, Cursor, ChatGPT, and other AI apps.`,
  READ_FAILED: "The connected apps could not be read.",
  NONE: noneYetWords(CONNECTED_APP),
  UNNAMED: "Unnamed app",
  DISCONNECT: "Disconnect",
  REVOKED: `Disconnected. Its access ends within ${MCP_ACCESS_TOKEN_MINUTES} minutes.`,
  THIS_COMPUTER: "This computer",
} as const;

export function mcpClientName(client: McpClient): string {
  return client.name ?? MCP_CLIENTS_WORDS.UNNAMED;
}

export function mcpClientDestinations(client: McpClient): string {
  const places = new Set(client.redirectUris.map(oauthRedirectDestination));

  return [...places]
    .map((place) => (place === ON_THIS_COMPUTER ? MCP_CLIENTS_WORDS.THIS_COMPUTER : place))
    .join(", ");
}

export function mcpClientRevokeQuestion(name: string) {
  return {
    title: `Disconnect ${name}?`,
    body: `${name} can no longer use your ${PRODUCT_NAME} account. Access it already holds stops working within ${MCP_ACCESS_TOKEN_MINUTES} minutes.`,
    verb: "Disconnect agent",
    running: "Disconnecting",
  } as const;
}

export function mcpClientRevokeRefused(name: string): string {
  return `Revoking ${name} didn't finish. Try again.`;
}

export function listedMcpClients(clients: readonly McpClient[]): readonly McpClient[] {
  return clients.filter((client) => client.clientId !== FIRST_PARTY_OAUTH_CLIENT_ID.CLI);
}
