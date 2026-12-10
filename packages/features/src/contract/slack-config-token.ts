import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  SLACK_CONFIG_TOKEN_QUERY,
  slackConfigTokenAnswerSchema,
  slackConfigTokenRequestSchema,
  slackConfigTokenSaveRequestSchema,
} from "../slack-config-token-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 4_096;

const slackConfigTokenQuerySchema = EffectSchema.Struct({
  [SLACK_CONFIG_TOKEN_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const slackConfigTokenContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.SLACK_CONFIG_TOKEN }))
    .input(slackConfigTokenQuerySchema)
    .output(EffectSchema.flip(slackConfigTokenAnswerSchema)),
  save: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.SLACK_CONFIG_TOKEN }))
    .input(exactInput(slackConfigTokenSaveRequestSchema))
    .output(EffectSchema.flip(slackConfigTokenAnswerSchema)),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.SLACK_CONFIG_TOKEN_REMOVE }),
    )
    .input(exactInput(slackConfigTokenRequestSchema))
    .output(EffectSchema.flip(slackConfigTokenAnswerSchema)),
};
