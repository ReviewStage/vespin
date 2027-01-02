export const SHORTLIST_STATE = {
  ACTIVE: "active",
  QUEUED: "queued",
} as const;

export type ShortlistState = (typeof SHORTLIST_STATE)[keyof typeof SHORTLIST_STATE];

export const SHORTLIST_SUBJECT = {
  TASK: "task",
  AGENT: "agent",
  PULL_REQUEST: "pull_request",
  THREAD: "thread",
} as const;

export type ShortlistSubjectKind = (typeof SHORTLIST_SUBJECT)[keyof typeof SHORTLIST_SUBJECT];
