import { sameRepository } from "@repo/wire";
import { GITHUB_ACCESS, type GitHubRepository } from "@repo/wire/github";
import { githubRepositoryFullNameSchema } from "./link-grammar.js";

export {
  GITHUB_ACCESS,
  GITHUB_REPOSITORIES_QUERY,
  GITHUB_REPOSITORY_SELECTION,
  type GitHubAccess,
  type GitHubIssueSummary,
  type GitHubPullRequestSummary,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
  type GitHubRepositoryIssueAnswer,
  type GitHubRepositoryPullRequestAnswer,
  type GitHubRepositorySelection,
  githubIssueSummarySchema,
  githubPullRequestNumberSchema,
  githubPullRequestSummarySchema,
  githubRepositoriesAnswerSchema,
  githubRepositoryIssueAnswerSchema,
  githubRepositoryPullRequestAnswerSchema,
  githubRepositorySchema,
  ISSUE_STATE,
  type IssueState,
  type WorkspaceTokenRepositoriesAnswer,
  type WorkspaceTokenRepository,
  workspaceTokenRepositoriesAnswerSchema,
  workspaceTokenRepositorySchema,
} from "@repo/wire/github";

export { githubRepositoryFullNameSchema };

export function sameTreeRepository(one: string | null, other: string | null): boolean {
  return (one === null && other === null) || sameRepository(one, other);
}

export const GITHUB_READER = {
  [GITHUB_ACCESS.APP]: "`gh`",
  [GITHUB_ACCESS.TOKEN]: "`gh api`",
} as const;

function lastPushedAt(repository: Pick<GitHubRepository, "updatedAt" | "pushedAt">): number {
  return repository.pushedAt ?? repository.updatedAt;
}

export function byLastPushed(
  one: Pick<GitHubRepository, "fullName" | "updatedAt" | "pushedAt">,
  other: Pick<GitHubRepository, "fullName" | "updatedAt" | "pushedAt">,
): number {
  return (
    lastPushedAt(other) - lastPushedAt(one) ||
    one.fullName.localeCompare(other.fullName, undefined, { sensitivity: "base" })
  );
}
