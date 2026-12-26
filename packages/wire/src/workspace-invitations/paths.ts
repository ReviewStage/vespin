import { WORKSPACES_PATH } from "../tasks/paths.js";

const INVITATIONS_PATH = `${WORKSPACES_PATH}/invitations` as const;

export const WORKSPACE_INVITATION_PATH = {
  ALL: INVITATIONS_PATH,
  BATCH: `${INVITATIONS_PATH}/batch`,
  CANCEL: `${INVITATIONS_PATH}/cancel`,
  OFFER: `${INVITATIONS_PATH}/offer`,
} as const;
