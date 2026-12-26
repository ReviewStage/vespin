export {
  GITHUB_CONNECT_CLAIM,
  type GitHubConnectClaim,
  type GitHubConnection,
} from "@repo/wire/github";

export const GITHUB_CONNECT_PAGE = {
  PATH: "/connect-github",
  INTENT_PARAM: "intent",
  DONE_PARAM: "done",
  ERROR_PARAM: "error",
  FLAG: "1",
} as const;
