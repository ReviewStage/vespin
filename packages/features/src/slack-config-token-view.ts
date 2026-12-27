import { PRODUCT_NAME } from "./product-name.js";
import type { SlackConfigTokenAnswer } from "./slack-config-token-wire.js";

export const SLACK_CONFIG_TOKEN_WORDS = {
  LABEL: "App configuration tokens",
  NEEDED: "Needed for adding your Managers to Slack.",
  REFUSED: "Slack refused your tokens.",
  STEPS: { LEAD: "Generate a configuration token for ", AT: " at " },
  OPEN: "api.slack.com/apps",
  ACCESS: "Access token",
  REFRESH: "Refresh token",
  SAVE: "Save tokens",
  SAVING: "Saving",
  REMOVE: "Remove",
  REMOVING: "Removing",
  READ_FAILED: "Couldn't check your Slack configuration tokens.",
  SAVE_FAILED: "The tokens could not be saved. Check that you copied both, then try again.",
  REMOVE_FAILED: "The tokens could not be removed. Try again.",
} as const;

export const SLACK_CONFIG_TOKEN_REMOVE_QUESTION = {
  title: "Remove your Slack configuration tokens?",
  body: `${PRODUCT_NAME} deletes the tokens it holds for you, and can't create Slack apps for your Managers until you add them again.`,
  verb: "Remove tokens",
} as const;

export type SlackConfigTokenRead = SlackConfigTokenAnswer | { readonly failure: string };

export function slackConfigTokenSaved(answer: SlackConfigTokenRead | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && answer.saved;
}

export function slackConfigTokenMissing(answer: SlackConfigTokenRead | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && !answer.saved;
}

export function slackConfigTokenSteps(teamName: string): string {
  const { LEAD, AT } = SLACK_CONFIG_TOKEN_WORDS.STEPS;

  return `${LEAD}${teamName}${AT}${SLACK_CONFIG_TOKEN_WORDS.OPEN}.`;
}
