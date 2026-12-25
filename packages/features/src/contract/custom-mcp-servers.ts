import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  CUSTOM_MCP_BOUNDS,
  customMcpAddAnswerSchema,
  customMcpAddRequestSchema,
  customMcpDeleteRequestSchema,
  customMcpServersAnswerSchema,
  customMcpSignInAnswerSchema,
  customMcpSignInRequestSchema,
  customMcpUpdateAnswerSchema,
  customMcpUpdateRequestSchema,
} from "../custom-mcp-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { bodyCap, declaredProcedure, exactInput } from "./base.js";

const ADD_BODY_BYTES =
  (CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS + 2 * CUSTOM_MCP_BOUNDS.MAX_CLIENT_CHARS) * 6 + 8_192;

const NAME_BODY_BYTES = 1_024;

export const customMcpServersContract = {
  list: declaredProcedure
    .meta(
      openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS }),
    )
    .output(EffectSchema.flip(customMcpServersAnswerSchema)),
  add: declaredProcedure
    .meta(bodyCap(ADD_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS }),
    )
    .input(exactInput(customMcpAddRequestSchema))
    .output(EffectSchema.flip(customMcpAddAnswerSchema)),
  update: declaredProcedure
    .meta(bodyCap(ADD_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_UPDATE,
      }),
    )
    .input(exactInput(customMcpUpdateRequestSchema))
    .output(EffectSchema.flip(customMcpUpdateAnswerSchema)),
  delete: declaredProcedure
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
