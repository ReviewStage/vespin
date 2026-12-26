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
    expose: {
      cli: {
        command: ["slack", "show"],
        description: "Show the workspace's Slack bot: its team and your notifications",
        flagByInput: {},
      },
      memberTool: {
        name: "read_slack_bot",
        description:
          "Read the workspace's own Slack bot as its Settings show it: whether this deployment holds the bot (configured), the Slack team it is connected to (absent while it is not), whether it writes the member the threads that wait on them (notifications). update_slack_bot sets them.",
      },
    },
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
    expose: {
      agentTool: {
        name: "list_slack_channels",
        description:
          "List the Slack team's channels as the Slack bot sees them: each with its `id`, `name`, whether it is `private`, whether the bot has `joined` it, and its `topic`, and your own current Slack thread where you have one. You may post and read as the bot only where it has joined; ask a person to add it elsewhere. A Manager's own Slack app joins a public channel when the Manager first posts there. An automation save_automation makes on a public channel's messages joins that channel itself. Private channels are listed only for a Manager with its own Slack app, and only those the app is in; a person adds the bot to one with /invite. Answers `accepted` with them, or `rejected` and why.",
      },
    },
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
    expose: {
      cli: {
        command: ["slack", "disconnect"],
        description:
          "Disconnect the workspace's Slack bot; it stays installed in Slack until its admins remove it",
        flagByInput: {},
      },
      memberTool: {
        name: "disconnect_slack_bot",
        description:
          "Disconnect the workspace's own Slack bot, as its Disconnect in Settings does: the bot starts no agent from Slack and writes no member of the workspace from then on, and every member's Slack id it kept is forgotten, though the bot stays installed in the Slack team until its admins remove it there. Connecting it again is done in the app. Only an owner or an admin of the workspace may; disconnecting one not connected changes nothing. Disconnect it only when the member asks for it.",
      },
    },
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
    expose: {
      cli: {
        command: ["slack", "set"],
        description: "Set your Slack notifications",
        flagByInput: {
          notifications: {
            name: "notifications",
            description: "Whether the bot writes you, in Slack, the threads that wait on you",
          },
        },
      },
      memberTool: {
        name: "update_slack_bot",
        description:
          "Set the member's own notifications from the workspace's own Slack bot, as its Settings do. An agent started from Slack works in the repository its message names, else the member's last one. Connecting and disconnecting the bot is not done here, and the bot is added to a channel from Slack with /invite. A refusal changes nothing unless it says the change is not confirmed.",
      },
    },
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
