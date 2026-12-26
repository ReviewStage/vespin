import { WORKSPACES_PATH } from "../tasks/paths.js";

export const WORKSPACE_GITHUB_PATH = {
  CONNECT: `${WORKSPACES_PATH}/github/connect`,
  DISCONNECT: `${WORKSPACES_PATH}/github/disconnect`,
  MOVE: `${WORKSPACES_PATH}/github/move`,
} as const;
