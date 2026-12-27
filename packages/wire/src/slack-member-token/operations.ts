import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { SLACK_MEMBER_TOKEN_PATH } from "./paths.js";
import {
  SLACK_MEMBER_TOKEN_QUERY,
  slackMemberTokenAnswerSchema,
  slackMemberTokenConnectAnswerSchema,
  slackMemberTokenRequestSchema,
} from "./slack-member-token-wire.js";

const BODY_BYTES = 1_024;

const slackMemberTokenQuerySchema = EffectSchema.Struct({
  [SLACK_MEMBER_TOKEN_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const slackMemberTokenOperations = [
  query({
    name: "slackMemberToken.read",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: SLACK_MEMBER_TOKEN_PATH.READ,
    input: slackMemberTokenQuerySchema,
    output: slackMemberTokenAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackMemberToken.connect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: SLACK_MEMBER_TOKEN_PATH.CONNECT,
    input: exactInput(slackMemberTokenRequestSchema),
    output: slackMemberTokenConnectAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackMemberToken.disconnect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: SLACK_MEMBER_TOKEN_PATH.DISCONNECT,
    input: exactInput(slackMemberTokenRequestSchema),
    output: slackMemberTokenAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
