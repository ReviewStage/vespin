import { WORKSPACES_PATH } from "../tasks/paths.js";

export const WORKSPACE_SENTRY_PATH = {
  INSTALL: `${WORKSPACES_PATH}/sentry/install`,
  INSTALLATIONS: `${WORKSPACES_PATH}/sentry/installations`,
  DISCONNECT: `${WORKSPACES_PATH}/sentry/disconnect`,
} as const;
