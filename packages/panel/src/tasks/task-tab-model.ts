export const MAIN_TAB = {
  OVERVIEW: "overview",
} as const;

export const SIDE_PANEL_TAB = {
  DESCRIPTION: "plan",
  INBOX: "inbox",
  COMMENTS: "comments",
} as const;

export type FixedSidePanelTab = (typeof SIDE_PANEL_TAB)[keyof typeof SIDE_PANEL_TAB];

export const SIDE_PANEL_TABS: readonly FixedSidePanelTab[] = Object.values(SIDE_PANEL_TAB);

export const PULL_REQUEST_VIEW = {
  CONVERSATION: "conversation",
  CHECKS: "checks",
  CHAPTERS: "chapters",
  FILES: "files",
} as const;

export type PullRequestView = (typeof PULL_REQUEST_VIEW)[keyof typeof PULL_REQUEST_VIEW];

export const SIDE_PANEL_WIDTH = {
  MIN: 280,
  DEFAULT: 400,
} as const;

export const THREAD_PANE_WIDTH = {
  MIN: SIDE_PANEL_WIDTH.MIN,
  DEFAULT: 400,
  DEFAULT_SHARE: 0.4,
  DEFAULT_MAX: 720,
} as const;
