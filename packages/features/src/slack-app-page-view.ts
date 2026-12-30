import { PRODUCT_NAME } from "./product-name.js";
import { SLACK_MANAGER_APP_ROW_STATE, type SlackManagerAppRow } from "./slack-manager-app-wire.js";

const BOT_NAME = `${PRODUCT_NAME} Slack bot`;

export const SLACK_APP_PAGE_WORDS = {
  BOT_NAME,
  BOT_USE: `Mention or DM @${PRODUCT_NAME} in Slack`,
  BOT_FIRST: `Connect the ${BOT_NAME} first`,
  ASK_TO_CONNECT: "An owner or admin needs to connect Slack to this workspace.",
  NO_MANAGERS: "No Managers",
  ADD_TO_SLACK: "Add to Slack",
  OPEN_IN_SLACK: "Open in Slack",
  REINSTALL: "Reinstall",
  HANDLE: "Slack handle",
  INSTALL_FAILED: "Slack could not be opened to install the app. Try again.",
  TOKENS: "Slack tokens",
} as const;

export const SLACK_TOKEN_STEP = {
  GENERATE: "Generate your configuration tokens for ",
  OPEN_SLACK: "Open Slack",
  PASTE: "Paste your tokens",
  ADD: "Add your Managers",
} as const;

export interface SlackManagerGroups {
  readonly inSlack: readonly SlackManagerAppRow[];
  readonly notInSlack: readonly SlackManagerAppRow[];
  readonly asksTokens: boolean;
}

export function slackManagerGroups(
  managers: readonly SlackManagerAppRow[],
  {
    botConnected,
    tokensMissing,
    tokensFailed = false,
  }: {
    readonly botConnected: boolean;
    readonly tokensMissing: boolean;
    readonly tokensFailed?: boolean;
  },
): SlackManagerGroups {
  const awaiting = botConnected && tokensMissing;
  const out = managers.filter(({ state }) => state !== SLACK_MANAGER_APP_ROW_STATE.INSTALLED);
  const made = out.filter(({ state }) => state !== SLACK_MANAGER_APP_ROW_STATE.NONE);

  return {
    inSlack: managers.filter(({ state }) => state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED),
    notInSlack: awaiting ? made : out,
    asksTokens: botConnected && (tokensFailed || (tokensMissing && made.length < out.length)),
  };
}
