import { listOAuthGrants, revokeOAuthClient } from "@repo/database/models/oauth-grants";
import type { McpClient, McpClientsAnswer } from "@repo/features/mcp-client-wire";
import { Effect } from "effect";
import { CLI_OAUTH_CLIENT, DESKTOP_OAUTH_CLIENT, IOS_OAUTH_CLIENT } from "../auth/oauth-clients.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";

const FIRST_PARTY_CLIENTS: readonly string[] = [DESKTOP_OAUTH_CLIENT.id, IOS_OAUTH_CLIENT.id];

const TOKEN_LISTED_CLIENTS: readonly string[] = [CLI_OAUTH_CLIENT.id];

export const mcpClientsRead = Effect.fn("web/mcpClientsRead")(function* (
  userId: string,
  serverUrl: string,
) {
  const grants = yield* hostedStoreOrUnavailable(
    listOAuthGrants(userId, { except: FIRST_PARTY_CLIENTS, tokenOnly: TOKEN_LISTED_CLIENTS }),
  );

  return {
    serverUrl,
    clients: grants.map(
      (grant): McpClient => ({
        clientId: grant.clientId,
        name: grant.name,
        redirectUris: grant.redirectUris,
        allowedAt: grant.allowedAt?.getTime() ?? null,
        lastRefreshedAt: grant.lastRefreshedAt?.getTime() ?? null,
      }),
    ),
  } satisfies McpClientsAnswer;
});

export const mcpClientRevoke = Effect.fn("web/mcpClientRevoke")(function* (
  userId: string,
  clientId: string,
  serverUrl: string,
) {
  if (!FIRST_PARTY_CLIENTS.includes(clientId)) {
    yield* hostedStoreOrUnavailable(revokeOAuthClient(userId, clientId));
  }

  return yield* mcpClientsRead(userId, serverUrl);
});
