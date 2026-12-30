import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  type SlackManagerAppFailure,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRenameAnswer,
  type SlackManagerAppRow,
} from "./slack-manager-app-wire.js";

const FAILURE_WORDS: Record<SlackManagerAppFailure, string> = {
  [SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING]:
    "Add your Slack app configuration tokens, then try again.",
  [SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED]:
    "Slack refused your configuration tokens. Paste new ones, then try again.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED]: "Slack turned down this manager's app.",
  [SLACK_MANAGER_APP_FAILURE.NAME_REFUSED]: "Slack doesn't allow this name. Try another.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED]: "Slack didn't answer. Try again.",
};

export const SLACK_MANAGER_APP_WORDS = {
  LABEL: "Slack app",
  INSTALLED_AS: "Installed as",
  CREATED_AS: "Created as",
  RENAME_TITLE: "Rename Slack app",
  RENAME_FAILED: "This manager's Slack app couldn't be renamed. Try again.",
  READ_FAILED: "Couldn't load this manager's Slack app.",
} as const;

export const SLACK_HANDLE_TOO_LONG_WORDS = `Use ${SLACK_MANAGER_HANDLE_MAX_CHARS} characters or fewer.`;

const TOKEN_FAILURES = [
  SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING,
  SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
] as const;

export type SlackTokenFailure = (typeof TOKEN_FAILURES)[number];

export type SlackManagerAppListRead = SlackManagerAppListAnswer | { readonly failure: string };

export type SlackManagerAppRenamed = SlackManagerAppRenameAnswer | { readonly failure: string };

export function slackManagerAppStandingOf(
  answer: SlackManagerAppListRead | undefined,
  agentId: string,
): SlackManagerAppRow | undefined {
  if (answer === undefined || !("managers" in answer)) return undefined;

  return answer.managers.find((manager) => manager.agentId === agentId);
}

export function slackInstalledHandleWords({
  state,
  handle,
}: Pick<SlackManagerAppRow, "state" | "handle">): string | undefined {
  return state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED && handle !== undefined
    ? `@${handle}`
    : undefined;
}

export function slackTokenFailureOf(
  answer: { readonly failure?: string | undefined } | undefined,
): SlackTokenFailure | undefined {
  return TOKEN_FAILURES.find((each) => each === answer?.failure);
}

export function slackHandleClashWords(channel: string): string {
  return `#${channel} already has this name, and the app's username would block it. Pick another handle.`;
}

export function slackManagerAppRefusalWords(refused: {
  readonly failure?: SlackManagerAppFailure;
}): string | undefined {
  return refused.failure === undefined ? undefined : FAILURE_WORDS[refused.failure];
}

export function slackManagerAppRenameRefusal(answer: SlackManagerAppRenamed): string | undefined {
  if (!("handle" in answer)) return SLACK_MANAGER_APP_WORDS.RENAME_FAILED;

  if (answer.handle !== null) return undefined;

  if (answer.clashingChannel !== undefined) return slackHandleClashWords(answer.clashingChannel);

  return slackManagerAppRefusalWords(answer) ?? SLACK_MANAGER_APP_WORDS.RENAME_FAILED;
}
