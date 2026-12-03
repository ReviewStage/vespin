/**
 * custom-mcp-servers.ts -- a member's own MCP servers (`custom-mcp-wire.ts`), as procedures: list them, add one, remove one, and sign in to one again.
 *
 * An add, and a sign-in, answers why it did nothing in its own body rather than as a
 * refusal, because the dialog that sent it says why beside its fields, and
 * a delete of a server the member does not keep removes nothing and answers
 * as any other; the three refuse only as any procedure may. A body refuses
 * a key it does not name (`exactInput`).
 */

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
} from "../custom-mcp-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { bodyCap, declaredProcedure, exactInput } from "./base.js";

/** An add is one header value, or a client ID and secret, at their bounds, at six bytes a character, and room for the rest. */
const ADD_BODY_BYTES =
  (CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS + 2 * CUSTOM_MCP_BOUNDS.MAX_CLIENT_CHARS) * 6 + 8_192;

/** A delete or a sign-in carries one name. */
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
