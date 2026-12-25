export const PULL_REQUEST_STATE = {
  OPEN: "open",
  DRAFT: "draft",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type PullRequestState = (typeof PULL_REQUEST_STATE)[keyof typeof PULL_REQUEST_STATE];

export const CHECK_SUMMARY = {
  PENDING: "pending",
  PASSING: "passing",
  FAILING: "failing",
  NONE: "none",
} as const;

export type CheckSummary = (typeof CHECK_SUMMARY)[keyof typeof CHECK_SUMMARY];
