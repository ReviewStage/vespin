import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { WORKSPACE_SLACK_BOT_PATH } from "./paths.js";
import {
  WORKSPACE_SLACK_BOT_QUERY,
  workspaceSlackBotAnswerSchema,
  workspaceSlackBotChannelRequestSchema,
  workspaceSlackBotChannelsAnswerSchema,
  workspaceSlackBotInstallAnswerSchema,
  workspaceSlackBotNotificationsRequestSchema,
  workspaceSlackBotRepositoryRequestSchema,
  workspaceSlackBotRequestSchema,
} from "./workspace-slack-bot-wire.js";

const BODY_BYTES = 1_024;

const workspaceSlackBotQuerySchema = EffectSchema.Struct({
  [WORKSPACE_SLACK_BOT_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceSlackBotOperations = [
  query({
    name: "workspaceSlackBot.read",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_SLACK_BOT_PATH.READ,
    input: workspaceSlackBotQuerySchema,
    output: workspaceSlackBotAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "workspaceSlackBot.channels",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_SLACK_BOT_PATH.CHANNELS,
    input: workspaceSlackBotQuerySchema,
    output: workspaceSlackBotChannelsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "workspaceSlackBot.install",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SLACK_BOT_PATH.INSTALL,
    input: exactInput(workspaceSlackBotRequestSchema),
    output: workspaceSlackBotInstallAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceSlackBot.disconnect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SLACK_BOT_PATH.DISCONNECT,
    input: exactInput(workspaceSlackBotRequestSchema),
    output: workspaceSlackBotAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceSlackBot.notifications",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SLACK_BOT_PATH.NOTIFICATIONS,
    input: exactInput(workspaceSlackBotNotificationsRequestSchema),
    output: workspaceSlackBotAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "workspaceSlackBot.repository",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SLACK_BOT_PATH.REPOSITORY,
    input: exactInput(workspaceSlackBotRepositoryRequestSchema),
    output: workspaceSlackBotAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
  mutation({
    name: "workspaceSlackBot.channel",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SLACK_BOT_PATH.CHANNEL,
    input: exactInput(workspaceSlackBotChannelRequestSchema),
    output: workspaceSlackBotAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
] as const;
