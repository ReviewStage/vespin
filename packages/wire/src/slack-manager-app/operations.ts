import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  SLACK_MANAGER_APP_QUERY,
  slackManagerAppCreateAnswerSchema,
  slackManagerAppCreateRequestSchema,
  slackManagerAppInstallUrlAnswerSchema,
  slackManagerAppListAnswerSchema,
  slackManagerAppRenameAnswerSchema,
  slackManagerAppRenameRequestSchema,
} from "./slack-manager-app-wire.js";

const MANAGER_APP_PATH = `${WORKSPACES_PATH}/slack-manager-app` as const;

const BODY_BYTES = 1_024;

const slackManagerAppQuerySchema = EffectSchema.Struct({
  [SLACK_MANAGER_APP_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const slackManagerAppOperations = [
  query({
    name: "slackManagerApp.list",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MANAGER_APP_PATH,
    input: slackManagerAppQuerySchema,
    output: slackManagerAppListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackManagerApp.create",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${MANAGER_APP_PATH}/create`,
    input: exactInput(slackManagerAppCreateRequestSchema),
    output: slackManagerAppCreateAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackManagerApp.installUrl",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${MANAGER_APP_PATH}/install-url`,
    input: exactInput(slackManagerAppCreateRequestSchema),
    output: slackManagerAppInstallUrlAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "slackManagerApp.rename",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${MANAGER_APP_PATH}/rename`,
    input: exactInput(slackManagerAppRenameRequestSchema),
    output: slackManagerAppRenameAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
