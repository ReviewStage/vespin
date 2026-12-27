import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import {
  CUSTOM_MCP_BOUNDS,
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpListRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
  customMcpUpdateAnswerSchema,
  customMcpUpdateRequestSchema,
} from "./custom-mcp-servers-wire.js";

const CUSTOM_MCP_SERVERS_PATH = "/api/account/custom-mcp-servers";

const ADD_BODY_BYTES =
  (CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS + 2 * CUSTOM_MCP_BOUNDS.MAX_CLIENT_CHARS) * 6 + 8_192;

const NAME_BODY_BYTES = 1_024;

const SINCE = 36;

export const customMcpServerOperations = [
  query({
    name: "customMcpServers.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: CUSTOM_MCP_SERVERS_PATH,
    input: exactInput(customMcpListRequestSchema),
    output: customMcpServersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "customMcpServers.add",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: CUSTOM_MCP_SERVERS_PATH,
    input: exactInput(customMcpAddRequestSchema),
    output: customMcpAddAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    bodyCapBytes: ADD_BODY_BYTES,
  }),
  mutation({
    name: "customMcpServers.update",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CUSTOM_MCP_SERVERS_PATH}/update`,
    input: exactInput(customMcpUpdateRequestSchema),
    output: customMcpUpdateAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    bodyCapBytes: ADD_BODY_BYTES,
  }),
  mutation({
    name: "customMcpServers.delete",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CUSTOM_MCP_SERVERS_PATH}/delete`,
    input: exactInput(customMcpDeleteRequestSchema),
    output: customMcpServersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    bodyCapBytes: NAME_BODY_BYTES,
  }),
  mutation({
    name: "customMcpServers.signIn",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CUSTOM_MCP_SERVERS_PATH}/sign-in`,
    input: exactInput(customMcpSignInRequestSchema),
    output: customMcpSignInAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    bodyCapBytes: NAME_BODY_BYTES,
  }),
] as const;
