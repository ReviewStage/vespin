import { Schema as EffectSchema } from "effect";
import { HTTP_METHOD } from "../json.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { MCP_CLIENT_QUERY, mcpClientIdSchema, mcpClientsAnswerSchema } from "./mcp-clients-wire.js";
import { MCP_CLIENTS_PATH } from "./paths.js";

const SINCE = 36;

export const mcpClientOperations = [
  query({
    name: "mcpClients.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MCP_CLIENTS_PATH,
    output: mcpClientsAnswerSchema,
    expose: {
      cli: {
        command: ["mcp", "clients"],
        description:
          "List the coding agents you allowed on Vespin's MCP server; mcp revoke revokes one",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "mcpClients.revoke",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: MCP_CLIENTS_PATH,
    input: EffectSchema.Struct({
      query: EffectSchema.Struct({ [MCP_CLIENT_QUERY.CLIENT_ID]: mcpClientIdSchema }),
    }),
    output: mcpClientsAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    expose: {
      cli: {
        command: ["mcp", "revoke"],
        description:
          "Revoke a coding agent you allowed on Vespin's MCP server: your consent and its tokens",
        flagByInput: {
          "query.clientId": {
            name: "client",
            description: "The client, by its id as mcp clients prints it",
          },
        },
      },
    },
  }),
] as const;
