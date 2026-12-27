export {
  WORKSPACE_SLACK_BOT_QUERY,
  type WorkspaceSlackBot,
  type WorkspaceSlackBotChannels,
  workspaceSlackBotAnswerSchema,
  workspaceSlackBotChannelsAnswerSchema,
  workspaceSlackBotRequestSchema,
} from "@repo/wire/workspace-slack-bot";

export function slackChannelNamed<Channel extends { readonly id: string; readonly name: string }>(
  channels: readonly Channel[],
  named: string,
): Channel | undefined {
  const name = named.replace(/^#/u, "").toLowerCase();

  return (
    channels.find((channel) => channel.id.toLowerCase() === name) ??
    channels.find((channel) => channel.name.toLowerCase() === name)
  );
}
