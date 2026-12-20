import type { WorkspaceSlackBot } from "@repo/features/slack-bot-wire";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { answer, confirmOrYes } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";

const NOTIFICATIONS_WORD = { on: true, off: false } as const;

function slackBotJson({
  txid: _txid,
  channels: _channels,
  defaultRepository: _defaultRepository,
  ...slackBot
}: WorkspaceSlackBot) {
  return slackBot;
}

function slackBotLines(slackBot: WorkspaceSlackBot): string[] {
  if (!slackBot.configured) return ["This service has no Slack bot set up."];

  if (slackBot.team === undefined) {
    return [
      "The Slack bot is not connected to this workspace; an owner or admin connects it in Settings.",
    ];
  }

  return [
    `Connected to ${slackBot.team.name} (${slackBot.team.id}).`,
    `  Notifications: ${slackBot.notifications === false ? "off" : "on"}`,
  ];
}

const showCommand = Command.make("show", {}, () =>
  Effect.gen(function* () {
    const { workspace } = yield* resolveWorkspace;
    const { hosted } = yield* session;

    const slackBot = yield* askService(hosted.workspaceSlackBot.read, {
      workspaceId: workspace.id,
    });

    yield* answer({
      json: slackBotJson(slackBot),
      lines: slackBotLines(slackBot),
      ids: slackBot.team === undefined ? [] : [slackBot.team.id],
    });
  }),
).pipe(
  Command.withDescription(
    "Show the workspace's Slack bot: its team and your notifications",
  ),
  Command.withExamples([
    { command: "vespin slack show", description: "The workspace's Slack bot" },
  ]),
);

const setCommand = Command.make(
  "set",
  {
    notifications: Flag.Literals("notifications", ["on", "off"]).pipe(
      Flag.withDescription("Whether the bot writes you, in Slack, the threads that wait on you"),
    ),
  },
  ({ notifications }) =>
    Effect.gen(function* () {
      const { workspace } = yield* resolveWorkspace;
      const { hosted } = yield* session;

      const slackBot = yield* askService(hosted.workspaceSlackBot.notifications, {
        workspaceId: workspace.id,
        notifications: NOTIFICATIONS_WORD[notifications],
      });

      yield* answer({
        json: slackBotJson(slackBot),
        lines: slackBotLines(slackBot),
        ids: slackBot.team === undefined ? [] : [slackBot.team.id],
      });
    }),
).pipe(
  Command.withDescription("Set your Slack notifications"),
  Command.withExamples([
    { command: "vespin slack set --notifications off", description: "Stop the bot writing you" },
  ]),
);

const disconnectCommand = Command.make(
  "disconnect",
  {
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Disconnect without asking; required when stdin is not a terminal"),
    ),
  },
  ({ yes }) =>
    Effect.gen(function* () {
      const { workspace } = yield* resolveWorkspace;
      yield* confirmOrYes(
        `Disconnect the Slack bot from ${workspace.name}? It starts no agent from Slack and writes no member after.`,
        yes,
      );
      const { hosted } = yield* session;

      const slackBot = yield* askService(hosted.workspaceSlackBot.disconnect, {
        workspaceId: workspace.id,
      });

      yield* answer({
        json: slackBotJson(slackBot),
        lines: slackBotLines(slackBot),
        ids: [],
      });
    }),
).pipe(
  Command.withDescription(
    "Disconnect the workspace's Slack bot; it stays installed in Slack until its admins remove it",
  ),
  Command.withExamples([
    { command: "vespin slack disconnect --yes", description: "Disconnect without asking" },
  ]),
);

export const slackCommand = Command.make("slack").pipe(
  Command.withDescription("Read, set, and disconnect the workspace's Slack bot"),
  Command.withSubcommands([showCommand, setCommand, disconnectCommand]),
  Command.withExamples([
    { command: "vespin slack show", description: "The workspace's Slack bot" },
  ]),
);
