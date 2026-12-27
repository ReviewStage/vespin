import { WORKSPACES_PATH } from "../tasks/paths.js";

const MEMBER_TOKEN_PATH = `${WORKSPACES_PATH}/slack-member-token` as const;

export const SLACK_MEMBER_TOKEN_PATH = {
  READ: MEMBER_TOKEN_PATH,
  CONNECT: `${MEMBER_TOKEN_PATH}/connect`,
  DISCONNECT: `${MEMBER_TOKEN_PATH}/disconnect`,
} as const;
