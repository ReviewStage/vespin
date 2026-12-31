import type { GitHubTokenAnswerView } from "./agent-view.js";
import {
  GITHUB_TOKEN_REJECTION,
  GITHUB_TOKEN_STATUS,
  type GitHubTokenRejection,
  type GitHubTokenStatus,
  type GitHubTokenSummary,
} from "./github-token-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { dayText } from "./time-format.js";

export const GITHUB_TOKEN_WORDS = {
  LABEL: "GitHub personal access token",
  SEARCH: "classic token PAT add manage",
  TITLE: "Personal access token",
  ADD: "Add",
  DISCONNECT: "Disconnect",
  CREATE: "Create a classic token",
  OPEN: "Open GitHub",
  PASTE: "Paste the token",
  EXAMPLE: "ghp_…",
  CHECKING: "Checking the token",
  READ_FAILED: "Couldn't load the token.",
  SAVE_FAILED: "The token could not be saved. Try again.",
  REMOVE_FAILED: "The token could not be removed. Try again.",
} as const;

export const GITHUB_TOKEN_DISCONNECT_QUESTION = {
  title: "Disconnect your GitHub token?",
  body: `${PRODUCT_NAME} deletes the token it holds, and your pull requests stop using it until you add one again.`,
  verb: "Disconnect token",
  running: "Disconnecting",
} as const;

export function githubTokenRejectionWords(rejection: GitHubTokenRejection): string {
  switch (rejection) {
    case GITHUB_TOKEN_REJECTION.FINE_GRAINED:
      return "This isn't a classic token. Create a classic token and paste that.";
    case GITHUB_TOKEN_REJECTION.INVALID:
      return "GitHub rejected this token. Check that you copied all of it, or create a new one.";
    case GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE:
      return "This token is missing the repo scope. Create a new token with repo ticked.";
    case GITHUB_TOKEN_REJECTION.UNREACHABLE:
      return "GitHub could not be reached. Try again.";
    case GITHUB_TOKEN_REJECTION.TOO_MANY_TRIES:
      return "Too many tokens tried in the last hour. Try again later.";
  }
}

export function githubTokenSaveRefusedWords(answer: GitHubTokenAnswerView): string | undefined {
  if ("failure" in answer) return GITHUB_TOKEN_WORDS.SAVE_FAILED;

  return answer.rejected === undefined ? undefined : githubTokenRejectionWords(answer.rejected);
}

export function githubTokenProblemWords(status: GitHubTokenStatus): string | undefined {
  switch (status) {
    case GITHUB_TOKEN_STATUS.VERIFIED:
      return undefined;
    case GITHUB_TOKEN_STATUS.INVALID:
      return "GitHub rejected this token. Disconnect it and add a new one.";
    case GITHUB_TOKEN_STATUS.UNREADABLE:
      return "This token can no longer be loaded. Disconnect it and add it again.";
  }
}

export function githubTokenLine(
  token: GitHubTokenSummary & { readonly sending?: true },
  now: number,
): string {
  if (token.sending === true) return `${GITHUB_TOKEN_WORDS.CHECKING} ending ${token.hint}`;

  if (token.expiresAt === null) return "No expiry";

  return `${token.expiresAt <= now ? "Expired" : "Expires"} ${dayText(token.expiresAt)}`;
}
