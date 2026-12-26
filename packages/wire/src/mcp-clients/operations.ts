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
      memberTool: {
        name: "list_mcp_clients",
        description:
          "List the outside MCP clients the member allowed to act for them on Vespin's MCP server, as Settings › MCP lists them, and the server's address: each client by its id and name, where it signs in, when the member allowed it, and when it last renewed its access. revoke_mcp_client revokes one.",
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
      memberTool: {
        name: "revoke_mcp_client",
        description:
          "Revoke one outside MCP client the member allowed, by its id, as Revoke in Settings › MCP does: the member's own consent to it and the tokens it holds for them are deleted, and no other member's. It cannot renew its access, and its next sign-in asks the member again. Revoking the client making this call cuts that client off: its access ends within 15 minutes and it must sign in again. A client the member never allowed, or Vespin's own Mac or iPhone app, is left as it is.",
      },
    },
  }),
] as const;
