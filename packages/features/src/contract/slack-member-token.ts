import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  SLACK_MEMBER_TOKEN_QUERY,
  slackMemberTokenAnswerSchema,
  slackMemberTokenConnectAnswerSchema,
  slackMemberTokenRequestSchema,
} from "../slack-member-token-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

const slackMemberTokenQuerySchema = EffectSchema.Struct({
  [SLACK_MEMBER_TOKEN_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const slackMemberTokenContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.SLACK_MEMBER_TOKEN }))
    .input(slackMemberTokenQuerySchema)
    .output(EffectSchema.flip(slackMemberTokenAnswerSchema)),
  connect: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.SLACK_MEMBER_TOKEN_CONNECT }),
    )
    .input(exactInput(slackMemberTokenRequestSchema))
    .output(EffectSchema.flip(slackMemberTokenConnectAnswerSchema)),
  disconnect: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.SLACK_MEMBER_TOKEN_DISCONNECT,
      }),
    )
    .input(exactInput(slackMemberTokenRequestSchema))
    .output(EffectSchema.flip(slackMemberTokenAnswerSchema)),
};
