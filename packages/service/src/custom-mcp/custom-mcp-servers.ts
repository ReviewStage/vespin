/**
 * custom-mcp-servers.ts -- a member's own MCP servers: list them, add one once it answered with its tools, and remove one.
 *
 * An add is refused before anything is sent where the Custom MCP servers
 * experiment is on in none of the member's workspaces, the member already
 * keeps a server of its name or as many as one may, or its address is no
 * public https host (`public-fetch.ts`). It then connects to the server
 * once, over that same fetch, and lists its tools: a server that refuses
 * the credential, cannot be reached, or answers as no MCP server is not
 * saved, and the answer says which. Only then is the row written, its
 * credential sealed under its own id, and the tools it listed kept beside
 * it. A header's value goes nowhere but its seal and the server.
 */

import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  addCustomMcpServer as addServerRow,
  type ListedCustomMcpServer,
  listCustomMcpServers,
  removeCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import { type KeyRing, sealCustomMcpCredential } from "@repo/database/models/provider-key-seal";
import { experimentOnInAnyWorkspaceOf } from "@repo/database/models/workspace-experiment-store";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_BOUNDS,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddAnswer,
  type CustomMcpAddFailure,
  type CustomMcpAddRequest,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
import { EXPERIMENT } from "@repo/settings";
import { DateTime, Effect, Option, Redacted, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import {
  listMcpToolSchemas,
  MCP_TOOLS_FAILURE,
  type McpCredential,
  type McpToolSchema,
  type McpToolsFailureReason,
} from "../integrations/mcp-tools.js";
import { resolvesPublicly } from "./public-fetch.js";

/** What a server's sealed credential holds: the one header it signs in with. */
const HeaderCredentialSchema = Schema.Struct({
  kind: Schema.Literal(CUSTOM_MCP_AUTH.HEADER),
  header: Schema.String,
  value: Schema.String,
});

const encodeCredential = Schema.encodeSync(Schema.fromJsonString(HeaderCredentialSchema));

const decodeTools = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

/** The most a server's tool listing may weigh as it is kept, in characters of JSON. */
const MAX_TOOLS_CHARS = 512 * 1024;

/** Whether a listing can be kept: within its bound, and with no NUL, which Postgres' JSON refuses. */
function keepable(tools: readonly McpToolSchema[]): boolean {
  const written = JSON.stringify(tools);

  return written.length <= MAX_TOOLS_CHARS && !written.includes("\\u0000");
}

/** Why a listing failed, as the add answers it. */
const LISTING_FAILURE: Readonly<Record<McpToolsFailureReason, CustomMcpAddFailure>> = {
  [MCP_TOOLS_FAILURE.REFUSED]: CUSTOM_MCP_ADD_FAILURE.REFUSED,
  [MCP_TOOLS_FAILURE.UNREACHABLE]: CUSTOM_MCP_ADD_FAILURE.UNREACHABLE,
  [MCP_TOOLS_FAILURE.REJECTED]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
  [MCP_TOOLS_FAILURE.UNREADABLE]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
};

function failed(reason: CustomMcpAddFailure): CustomMcpAddAnswer {
  return { added: false, reason };
}

function wireServer(row: ListedCustomMcpServer) {
  return {
    name: row.name,
    url: row.url,
    auth: row.auth,
    status: row.status,
    tools: Option.match(decodeTools(row.tools), {
      onNone: () => 0,
      onSome: (tools) => tools.length,
    }),
    createdAt: row.createdAt.getTime(),
  };
}

function credentialOf(request: CustomMcpAddRequest): McpCredential {
  return request.auth === CUSTOM_MCP_AUTH.HEADER
    ? {
        header: request.headerName.toLowerCase(),
        value: request.headerValue,
        secret: request.headerValue,
      }
    : undefined;
}

const serversAnswer = Effect.fn("web/customMcpServersAnswer")(function* (
  userId: string,
): Effect.fn.Return<CustomMcpServersAnswer, HostedRefusal, DatabaseServices> {
  const rows = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  return { servers: rows.map(wireServer) };
});

/** The member's servers in name order. */
export const listCustomMcpServersAnswer = serversAnswer;

/**
 * The member's server added once it listed its tools, or why it was not.
 * Its requests go out on the HTTP client it is handed, which the procedure
 * makes the public fetch's (`publicHttpClient`).
 */
export const addCustomMcpServer = Effect.fn("web/addCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  request: CustomMcpAddRequest,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices | HttpClient.HttpClient> {
  const on = yield* hostedStoreOrUnavailable(
    experimentOnInAnyWorkspaceOf(userId, EXPERIMENT.CUSTOM_MCP_SERVERS),
  );

  if (!on) return failed(CUSTOM_MCP_ADD_FAILURE.EXPERIMENT_OFF);
  const standing = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  if (standing.some((each) => each.name === request.name)) {
    return failed(CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN);
  }

  if (standing.length >= CUSTOM_MCP_BOUNDS.MAX_SERVERS) {
    return failed(CUSTOM_MCP_ADD_FAILURE.TOO_MANY);
  }

  if (!(yield* resolvesPublicly(request.url))) {
    return failed(CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS);
  }

  const credential = credentialOf(request);

  const listed = yield* Effect.result(listMcpToolSchemas(request.url, credential));

  if (Result.isFailure(listed)) return failed(LISTING_FAILURE[listed.failure.reason]);

  if (!keepable(listed.success)) return failed(CUSTOM_MCP_ADD_FAILURE.NOT_MCP);
  const id = randomUUID();

  const sealed =
    credential === undefined
      ? undefined
      : sealCustomMcpCredential(
          ring,
          { userId, serverId: id },
          Redacted.make(
            encodeCredential({
              kind: CUSTOM_MCP_AUTH.HEADER,
              header: credential.header,
              value: credential.value,
            }),
          ),
        );

  const added = yield* hostedStoreOrUnavailable(
    addServerRow({
      id,
      userId,
      name: request.name,
      url: request.url,
      auth: request.auth,
      status: CUSTOM_MCP_STATUS.CONNECTED,
      sealed,
      tools: listed.success,
      at: yield* DateTime.nowAsDate,
    }),
  );

  // Note that a name taken here was added by another of the member's requests since the check above.
  if (!added) return failed(CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN);

  return { added: true, servers: (yield* serversAnswer(userId)).servers };
});

/** The member's server of that name removed, where they keep one, answering their servers as they then stand. */
export const deleteCustomMcpServer = Effect.fn("web/deleteCustomMcpServer")(function* (
  userId: string,
  name: string,
): Effect.fn.Return<CustomMcpServersAnswer, HostedRefusal, DatabaseServices> {
  yield* hostedStoreOrUnavailable(removeCustomMcpServer(userId, name));

  return yield* serversAnswer(userId);
});
