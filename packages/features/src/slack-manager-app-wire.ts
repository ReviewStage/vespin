export {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_QUERY,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppCreateAnswer,
  type SlackManagerAppFailure,
  type SlackManagerAppInstallUrlAnswer,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRenameAnswer,
  type SlackManagerAppRow,
  type SlackManagerAppRowState,
  slackManagerAppCreateRequestSchema,
  slackManagerAppInstallOpenedSchema,
  slackManagerAppListRequestSchema,
  slackManagerAppRenameRequestSchema,
} from "@repo/wire/slack-manager-app";

export const SLACK_MANAGER_HANDLE_MAX_CHARS = 35;

const SLACK_USERNAME_MAX_CHARS = 21;

const NAME_SEPARATORS = /[\s._-]+/gu;

function slackNameKey(name: string, maxChars: number): string {
  return name.trim().toLowerCase().slice(0, maxChars).replace(NAME_SEPARATORS, "-");
}

export function slackHandleClashingChannel(
  handle: string,
  channelNames: readonly string[],
): string | undefined {
  const key = slackNameKey(handle, SLACK_USERNAME_MAX_CHARS);

  if (key === "") return undefined;

  return channelNames.find((name) => slackNameKey(name, name.length) === key);
}

const SLACK_APP_REDIRECT_URL = "https://slack.com/app_redirect";

export function slackManagerAppUrl(appId: string, teamId: string): string {
  const url = new URL(SLACK_APP_REDIRECT_URL);
  url.searchParams.set("app", appId);
  url.searchParams.set("team", teamId);

  return url.toString();
}
