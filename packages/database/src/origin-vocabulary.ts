export const ORIGIN_KIND = {
  MEMBER_MESSAGE: "member_message",
  SLACK_MESSAGE: "slack_message",
  AUTOMATION_RUN: "automation_run",
  INITIATIVE: "initiative",
} as const;

export type OriginKind = (typeof ORIGIN_KIND)[keyof typeof ORIGIN_KIND];

export const ORIGIN_SUBJECT = {
  TASK: "task",
  AGENT: "agent",
  PULL_REQUEST: "pull_request",
  MESSAGE: "message",
  ASK: "ask",
  RUN: "run",
} as const;

export type OriginSubjectKind = (typeof ORIGIN_SUBJECT)[keyof typeof ORIGIN_SUBJECT];

export const ORIGIN_LINK_HOW = {
  NAMED: "named",
  ONLY: "only",
  INFERRED: "inferred",
  INHERITED: "inherited",
} as const;

export type OriginLinkHow = (typeof ORIGIN_LINK_HOW)[keyof typeof ORIGIN_LINK_HOW];
