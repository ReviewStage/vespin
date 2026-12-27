import { customMcpNameSchema, customMcpUrlSchema } from "@repo/wire/custom-mcp-servers";
import { Schema as EffectSchema } from "effect";

export {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_BOUNDS,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddAnswer,
  type CustomMcpAddFailure,
  type CustomMcpAddRequest,
  type CustomMcpAuth,
  type CustomMcpReconnectRequest,
  type CustomMcpServersAnswer,
  type CustomMcpSignInAnswer,
  type CustomMcpStatus,
  type CustomMcpUpdateAnswer,
  type CustomMcpUpdateRequest,
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpHeaderNameSchema,
  customMcpListRequestSchema,
  customMcpNameReserved,
  customMcpNameSchema,
  customMcpReconnectRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
  customMcpUpdateAnswerSchema,
  customMcpUpdateRequestSchema,
  customMcpUrlSchema,
} from "@repo/wire/custom-mcp-servers";

export const isCustomMcpName = EffectSchema.is(customMcpNameSchema);

export function sameCustomMcpOrigin(one: string, other: string): boolean {
  const origin = URL.parse(one)?.origin;

  return origin !== undefined && origin === URL.parse(other)?.origin;
}

export const isCustomMcpUrl = EffectSchema.is(customMcpUrlSchema);

export const CUSTOM_MCP_CALLBACK_QUERY = {
  CODE: "code",
  STATE: "state",
  ISSUER: "iss",
  ERROR: "error",
} as const;
