import { WORKSPACES_PATH } from "../tasks/paths.js";

export const WORKSPACE_LINEAR_PATH = {
  INSTALL: `${WORKSPACES_PATH}/linear/install`,
  INSTALLATIONS: `${WORKSPACES_PATH}/linear/installations`,
  DISCONNECT: `${WORKSPACES_PATH}/linear/disconnect`,
} as const;
