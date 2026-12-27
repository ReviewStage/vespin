export const GITHUB_WEBHOOK_EVENT = {
  PING: "ping",
  INSTALLATION: "installation",
  INSTALLATION_REPOSITORIES: "installation_repositories",
  APP_AUTHORIZATION: "github_app_authorization",
  REPOSITORY: "repository",
  PULL_REQUEST: "pull_request",
  PULL_REQUEST_REVIEW: "pull_request_review",
  PULL_REQUEST_REVIEW_COMMENT: "pull_request_review_comment",
  PULL_REQUEST_REVIEW_THREAD: "pull_request_review_thread",
  ISSUE_COMMENT: "issue_comment",
  ISSUES: "issues",
  PUSH: "push",
  RELEASE: "release",
  CHECK_SUITE: "check_suite",
  CHECK_RUN: "check_run",
  STATUS: "status",
} as const;

export const HANDLED_WEBHOOK_EVENTS: ReadonlySet<string> = new Set(
  Object.values(GITHUB_WEBHOOK_EVENT),
);
