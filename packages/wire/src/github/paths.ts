const REPOSITORIES_PATH = "/api/github/repositories";

export const GITHUB_PATH = {
  CONNECT: "/api/github/connect",
  CONNECT_CLAIM: "/api/github/connect/claim",
  CONNECTION: "/api/github/connection",
  DISCONNECT: "/api/github/disconnect",
  REPOSITORIES: REPOSITORIES_PATH,
  REPOSITORY_FILE: `${REPOSITORIES_PATH}/file`,
  REPOSITORY_TREE: `${REPOSITORIES_PATH}/tree`,
  REPOSITORY_SKILLS: `${REPOSITORIES_PATH}/skills`,
  REPOSITORY_PULL_REQUEST: `${REPOSITORIES_PATH}/pull-request`,
  REPOSITORY_ISSUE: `${REPOSITORIES_PATH}/issue`,
  TOKEN_REPOSITORIES: "/api/github/token-repositories",
  TOKEN_REPOSITORIES_SET: "/api/github/token-repositories/set",
  APP_REPOSITORIES: "/api/github/app-repositories",
  APP_REPOSITORIES_SET: "/api/github/app-repositories/set",
} as const;
