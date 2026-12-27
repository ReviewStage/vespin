import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { listOAuthGrants, revokeOAuthClient } from "@repo/database/models/oauth-grants";
import type { McpClient, McpClientsAnswer } from "@repo/features/mcp-client-wire";
import { Effect } from "effect";
import { CLI_OAUTH_CLIENT, DESKTOP_OAUTH_CLIENT, IOS_OAUTH_CLIENT } from "../auth/oauth-clients.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";

const FIRST_PARTY_CLIENTS: readonly string[] = [DESKTOP_OAUTH_CLIENT.id, IOS_OAUTH_CLIENT.id];

const TOKEN_LISTED_CLIENTS: readonly string[] = [CLI_OAUTH_CLIENT.id];

export const mcpClientsRead = Effect.fn("web/mcpClientsRead")(function* (
  db: MemberDatabase,
  serverUrl: string,
) {
  const grants = yield* hostedStoreOrUnavailable(
    listOAuthGrants(db, { except: FIRST_PARTY_CLIENTS, tokenOnly: TOKEN_LISTED_CLIENTS }),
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
  db: MemberDatabase,
  clientId: string,
  serverUrl: string,
) {
  if (!FIRST_PARTY_CLIENTS.includes(clientId)) {
    yield* hostedStoreOrUnavailable(revokeOAuthClient(db, clientId));
  }

  return yield* mcpClientsRead(db, serverUrl);
});
