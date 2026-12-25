import { WORKSPACES_PATH } from "../tasks/paths.js";

const SLACK_BOT_PATH = `${WORKSPACES_PATH}/slack-bot` as const;

export const WORKSPACE_SLACK_BOT_PATH = {
  READ: SLACK_BOT_PATH,
  CHANNELS: `${SLACK_BOT_PATH}/channels`,
  INSTALL: `${SLACK_BOT_PATH}/install`,
  DISCONNECT: `${SLACK_BOT_PATH}/disconnect`,
  NOTIFICATIONS: `${SLACK_BOT_PATH}/notifications`,
  REPOSITORY: `${SLACK_BOT_PATH}/repository`,
  CHANNEL: `${SLACK_BOT_PATH}/channel`,
} as const;
