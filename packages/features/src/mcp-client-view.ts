import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { mcpClientIdSchema } from "./mcp-client-wire.js";

export const MCP_CLIENTS_CALL_FAILURE = failureSetOf(operationsContract.mcpClients);

export const mcpClientsViewSchema = answerView(operationsContract.mcpClients.list);

export type McpClientsView = typeof mcpClientsViewSchema.Type;

export const mcpClientRevokeParamsSchema = EffectSchema.Struct({ clientId: mcpClientIdSchema });
