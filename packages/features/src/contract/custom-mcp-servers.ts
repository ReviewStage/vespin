import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  CUSTOM_MCP_BOUNDS,
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpListRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
} from "../custom-mcp-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const ADD_BODY_BYTES =
  (CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS + 2 * CUSTOM_MCP_BOUNDS.MAX_CLIENT_CHARS) * 6 + 8_192;

const NAME_BODY_BYTES = 1_024;

export const customMcpServersContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(
      openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS }),
    )
    .input(exactInput(customMcpListRequestSchema))
    .output(EffectSchema.flip(customMcpServersAnswerSchema)),
  add: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(ADD_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS }),
    )
    .input(exactInput(customMcpAddRequestSchema))
    .output(EffectSchema.flip(customMcpAddAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_DELETE,
      }),
    )
    .input(exactInput(customMcpDeleteRequestSchema))
    .output(EffectSchema.flip(customMcpServersAnswerSchema)),
  signIn: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_SIGN_IN,
      }),
    )
    .input(exactInput(customMcpSignInRequestSchema))
    .output(EffectSchema.flip(customMcpSignInAnswerSchema)),
};
