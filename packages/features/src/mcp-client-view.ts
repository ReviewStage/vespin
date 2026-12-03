import { Schema as EffectSchema } from "effect";
import { mcpClientsContract } from "./contract/mcp-clients.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { mcpClientIdSchema } from "./mcp-client-wire.js";

export const MCP_CLIENTS_CALL_FAILURE = failureSetOf(mcpClientsContract);

export const mcpClientsViewSchema = answerView(mcpClientsContract.list);

export type McpClientsView = typeof mcpClientsViewSchema.Type;

export const mcpClientRevokeParamsSchema = EffectSchema.Struct({ clientId: mcpClientIdSchema });
