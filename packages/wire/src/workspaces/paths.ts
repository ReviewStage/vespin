import { WORKSPACES_PATH } from "../tasks/paths.js";

export const WORKSPACE_PATH = {
  RENAME: `${WORKSPACES_PATH}/rename`,
  SLUG_SET: `${WORKSPACES_PATH}/slug/set`,
  PHOTO_SET: `${WORKSPACES_PATH}/photo/set`,
  EXPERIMENT_SET: `${WORKSPACES_PATH}/experiment/set`,
  PULL_REQUEST_FOOTER_SET: `${WORKSPACES_PATH}/pull-request-footer/set`,
  MEMBERS: `${WORKSPACES_PATH}/members`,
  MACHINES: `${WORKSPACES_PATH}/machines`,
  MEMBERS_REMOVE: `${WORKSPACES_PATH}/members/remove`,
  MEMBERS_ROLE: `${WORKSPACES_PATH}/members/role`,
  TRANSFER: `${WORKSPACES_PATH}/transfer`,
  LEAVE: `${WORKSPACES_PATH}/leave`,
  DELETE: `${WORKSPACES_PATH}/delete`,
} as const;
