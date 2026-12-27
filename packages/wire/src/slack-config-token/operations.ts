import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  SLACK_CONFIG_TOKEN_QUERY,
  slackConfigTokenAnswerSchema,
  slackConfigTokenRequestSchema,
  slackConfigTokenSaveRequestSchema,
} from "./slack-config-token-wire.js";

const CONFIG_TOKEN_PATH = `${WORKSPACES_PATH}/slack-config-token` as const;

const BODY_BYTES = 4_096;

const slackConfigTokenQuerySchema = EffectSchema.Struct({
  [SLACK_CONFIG_TOKEN_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const slackConfigTokenOperations = [
  query({
    name: "slackConfigToken.read",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: CONFIG_TOKEN_PATH,
    input: slackConfigTokenQuerySchema,
    output: slackConfigTokenAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackConfigToken.save",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: CONFIG_TOKEN_PATH,
    input: exactInput(slackConfigTokenSaveRequestSchema),
    output: slackConfigTokenAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackConfigToken.remove",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${CONFIG_TOKEN_PATH}/remove`,
    input: exactInput(slackConfigTokenRequestSchema),
    output: slackConfigTokenAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
