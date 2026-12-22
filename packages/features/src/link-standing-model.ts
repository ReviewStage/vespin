import { repositoryParts } from "@repo/wire";
import { type GitHubPerson, PULL_REQUEST_STATE, type PullRequestState } from "./agent-wire.js";
import { isBotLogin } from "./github-login.js";
import type {
  GitHubPullRequestSummary,
  GitHubRepositoryIssueAnswer,
  GitHubRepositoryPullRequestAnswer,
  IssueState,
} from "./github-repositories-wire.js";
import { issueAddressOf, pullRequestAddressOf } from "./link-grammar.js";
import { PULL_REQUEST_STATE_LABEL, QUEUED_LABEL } from "./pull-request-model.js";
import type { Workspace } from "./workspace-wire.js";

export interface LinkStanding {
  readonly key: string;
  readonly title: string;
  readonly state: string | undefined;
  readonly pullRequest: StandingPullRequest | undefined;
  readonly issue: { readonly number: number; readonly state: IssueState } | undefined;
  readonly opener: GitHubPerson | undefined;
}

export function openerOf(summary: {
  readonly author?: string;
  readonly authorAvatarUrl?: string;
  readonly authorBot?: boolean;
}): GitHubPerson | undefined {
  const { author, authorAvatarUrl, authorBot } = summary;

  if (author === undefined) return undefined;
  const person = { login: author, bot: authorBot ?? isBotLogin(author) };

  return authorAvatarUrl === undefined ? person : { ...person, avatarUrl: authorAvatarUrl };
}

export interface StandingPullRequest {
  readonly number: number;
  readonly state: PullRequestState;
  readonly lines: { readonly additions: number; readonly deletions: number } | undefined;
  readonly files: number | undefined;
  readonly when: { readonly moment: PullRequestMoment; readonly at: number } | undefined;
  readonly branches: { readonly base: string; readonly head: string } | undefined;
  readonly labels: readonly { readonly name: string; readonly color: string }[];
  readonly comments: number | undefined;
  readonly commits: number | undefined;
  readonly queued?: true;
}

export const PULL_REQUEST_MOMENT = {
  OPENED: "opened",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type PullRequestMoment = (typeof PULL_REQUEST_MOMENT)[keyof typeof PULL_REQUEST_MOMENT];

function whenOf(pullRequest: GitHubPullRequestSummary): StandingPullRequest["when"] {
  if (pullRequest.state === PULL_REQUEST_STATE.MERGED && pullRequest.mergedAt !== undefined) {
    return { moment: PULL_REQUEST_MOMENT.MERGED, at: pullRequest.mergedAt };
  }

  if (pullRequest.state === PULL_REQUEST_STATE.CLOSED && pullRequest.closedAt !== undefined) {
    return { moment: PULL_REQUEST_MOMENT.CLOSED, at: pullRequest.closedAt };
  }

  return pullRequest.openedAt === undefined
    ? undefined
    : { moment: PULL_REQUEST_MOMENT.OPENED, at: pullRequest.openedAt };
}

function standingPullRequestOf(pullRequest: GitHubPullRequestSummary): StandingPullRequest {
  return {
    number: pullRequest.number,
    state: pullRequest.state,
    lines:
      pullRequest.additions === undefined || pullRequest.deletions === undefined
        ? undefined
        : { additions: pullRequest.additions, deletions: pullRequest.deletions },
    files: pullRequest.changedFiles,
    when: whenOf(pullRequest),
    branches:
      pullRequest.baseRef === undefined || pullRequest.headRef === undefined
        ? undefined
        : { base: pullRequest.baseRef, head: pullRequest.headRef },
    labels: pullRequest.labels ?? [],
    comments: pullRequest.comments,
    commits: pullRequest.commits,
    ...(queuedOf(pullRequest) ? { queued: true } : undefined),
  };
}

function queuedOf(pullRequest: GitHubPullRequestSummary): boolean {
  return pullRequest.queued === true && pullRequest.state === PULL_REQUEST_STATE.OPEN;
}

const ISSUE_WORDS = {
  open: "Open",
  closed: "Closed",
  "not-planned": "Not planned",
} as const satisfies Record<IssueState, string>;

const GITHUB_PAGE = { PULL_REQUEST: "pull-request", ISSUE: "issue" } as const;

type GitHubPage = (typeof GITHUB_PAGE)[keyof typeof GITHUB_PAGE];

export interface GitHubPageAsked {
  readonly page: GitHubPage;
  readonly repository: string;
  readonly number: number;
}

export function githubPageAsked(address: string): GitHubPageAsked | undefined {
  const pullRequest = pullRequestAddressOf(address);

  if (pullRequest !== undefined) return { page: GITHUB_PAGE.PULL_REQUEST, ...pullRequest };
  const issue = issueAddressOf(address);

  return issue === undefined ? undefined : { page: GITHUB_PAGE.ISSUE, ...issue };
}

export function githubPageKey(asked: Pick<GitHubPageAsked, "repository" | "number">): string {
  return `${repositoryParts(asked.repository).repo}#${asked.number}`;
}

export function linkStandingOf(
  asked: GitHubPageAsked,
  held: GitHubRepositoryPullRequestAnswer | GitHubRepositoryIssueAnswer,
): LinkStanding | undefined {
  const key = githubPageKey(asked);

  if ("issue" in held) {
    const { issue } = held;

    return issue === null
      ? undefined
      : {
          key,
          title: issue.title,
          state: ISSUE_WORDS[issue.state],
          pullRequest: undefined,
          issue: { number: issue.number, state: issue.state },
          opener: openerOf(issue),
        };
  }

  const { pullRequest } = held;

  return pullRequest === null
    ? undefined
    : {
        key,
        title: pullRequest.title,
        state: queuedOf(pullRequest) ? QUEUED_LABEL : PULL_REQUEST_STATE_LABEL[pullRequest.state],
        pullRequest: standingPullRequestOf(pullRequest),
        issue: undefined,
        opener: openerOf(pullRequest),
      };
}

export interface LinkWorkspaceAround {
  readonly id: string | undefined;
}

type StandingsWorkspace = Pick<Workspace, "id" | "github">;

export function standingsWorkspaceId(
  workspaces: readonly StandingsWorkspace[],
  around: LinkWorkspaceAround | undefined,
  chosen: StandingsWorkspace | undefined,
): string | undefined {
  const workspace =
    around === undefined ? chosen : workspaces.find((each) => each.id === around.id);

  return workspace?.github?.active === true ? workspace.id : undefined;
}
